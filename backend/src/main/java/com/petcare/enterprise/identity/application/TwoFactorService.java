package com.petcare.enterprise.identity.application;

import com.petcare.enterprise.audit.application.AuditLogWriter;
import com.petcare.enterprise.audit.application.AuditMetadata;
import com.petcare.enterprise.audit.application.AuditMetadataProvider;
import com.petcare.enterprise.audit.application.AuditRecord;
import com.petcare.enterprise.audit.application.CorrelationIdProvider;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class TwoFactorService implements TwoFactorUseCase {

    private static final String ENTITY_TYPE = "USER";
    private static final int RECOVERY_CODE_COUNT = 8;
    private static final int MAX_FAILED_ATTEMPTS = 5;
    private static final Duration LOCK_DURATION = Duration.ofMinutes(5);

    private final TwoFactorRepository twoFactorRepository;
    private final TwoFactorCrypto twoFactorCrypto;
    private final IdentityRepository identityRepository;
    private final PasswordHasher passwordHasher;
    private final AccessTokenIssuer accessTokenIssuer;
    private final AuthenticationEventWriter eventWriter;
    private final AuditMetadataProvider auditMetadataProvider;
    private final AuditLogWriter auditLogWriter;
    private final CorrelationIdProvider correlationIdProvider;
    private final Clock clock;

    TwoFactorService(
            TwoFactorRepository twoFactorRepository,
            TwoFactorCrypto twoFactorCrypto,
            IdentityRepository identityRepository,
            PasswordHasher passwordHasher,
            AccessTokenIssuer accessTokenIssuer,
            AuthenticationEventWriter eventWriter,
            AuditMetadataProvider auditMetadataProvider,
            AuditLogWriter auditLogWriter,
            CorrelationIdProvider correlationIdProvider,
            Clock clock) {
        this.twoFactorRepository = Objects.requireNonNull(twoFactorRepository);
        this.twoFactorCrypto = Objects.requireNonNull(twoFactorCrypto);
        this.identityRepository = Objects.requireNonNull(identityRepository);
        this.passwordHasher = Objects.requireNonNull(passwordHasher);
        this.accessTokenIssuer = Objects.requireNonNull(accessTokenIssuer);
        this.eventWriter = Objects.requireNonNull(eventWriter);
        this.auditMetadataProvider = Objects.requireNonNull(auditMetadataProvider);
        this.auditLogWriter = Objects.requireNonNull(auditLogWriter);
        this.correlationIdProvider = Objects.requireNonNull(correlationIdProvider);
        this.clock = Objects.requireNonNull(clock);
    }

    @Override
    @Transactional(readOnly = true)
    public TwoFactorStatus status() {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        var state = twoFactorRepository.findState(metadata.tenantId(), metadata.actorUserId())
                .orElseThrow(UserManagementException::userNotFound);
        int remaining = state.enabled()
                ? twoFactorRepository.countUnusedRecoveryCodes(metadata.tenantId(), metadata.actorUserId())
                : 0;
        return new TwoFactorStatus(state.enabled(), state.enabledAt(), remaining);
    }

    @Override
    @Transactional
    public TwoFactorSetupResult beginSetup(String currentPassword) {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        var account = requireVerifiedPassword(metadata, currentPassword);

        String plainSecret = twoFactorCrypto.generateBase32Secret();
        String encrypted = twoFactorCrypto.encryptSecret(plainSecret);
        twoFactorRepository.savePendingSecret(metadata.tenantId(), metadata.actorUserId(), encrypted);

        String otpauthUri = twoFactorCrypto.buildOtpAuthUri(account.email(), plainSecret);
        return new TwoFactorSetupResult(plainSecret, otpauthUri);
    }

    @Override
    @Transactional
    public List<String> confirmSetup(String code) {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        if (code == null || code.isBlank()) {
            throw new SelfAccountValidationException("code", "Ingresa el código de 6 dígitos de tu app autenticadora.");
        }
        var state = twoFactorRepository.findState(metadata.tenantId(), metadata.actorUserId())
                .orElseThrow(UserManagementException::userNotFound);
        if (state.encryptedPendingSecret() == null || state.encryptedPendingSecret().isBlank()) {
            throw new SelfAccountValidationException("code", "Primero inicia la configuración de 2FA con tu contraseña actual.");
        }

        String plainSecret = twoFactorCrypto.decryptSecret(state.encryptedPendingSecret());
        Long matchedStep = twoFactorCrypto.verifyTotpCode(plainSecret, code);
        if (matchedStep == null) {
            throw new SelfAccountValidationException("code", "El código no es válido o expiró. Inténtalo nuevamente.");
        }

        List<String> plainRecoveryCodes = new ArrayList<>(RECOVERY_CODE_COUNT);
        List<String> hashedRecoveryCodes = new ArrayList<>(RECOVERY_CODE_COUNT);
        for (int i = 0; i < RECOVERY_CODE_COUNT; i++) {
            String raw = twoFactorCrypto.generateRecoveryCode();
            plainRecoveryCodes.add(raw);
            hashedRecoveryCodes.add(passwordHasher.hash(normalizeRecoveryCode(raw)));
        }

        Instant now = clock.instant();
        String activeEncrypted = twoFactorCrypto.encryptSecret(plainSecret);
        twoFactorRepository.enableTwoFactor(
                metadata.tenantId(),
                metadata.actorUserId(),
                activeEncrypted,
                matchedStep,
                now,
                hashedRecoveryCodes);

        auditLogWriter.append(new AuditRecord(
                UUID.randomUUID(),
                metadata.tenantId(),
                metadata.actorUserId(),
                metadata.branchId(),
                ENTITY_TYPE,
                metadata.actorUserId(),
                "TWO_FACTOR_ENABLED",
                now,
                null,
                metadata.correlationId(),
                Map.of("twoFactorEnabled", false),
                Map.of("twoFactorEnabled", true)));

        return List.copyOf(plainRecoveryCodes);
    }

    @Override
    @Transactional
    public void disable(String currentPassword) {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        requireVerifiedPassword(metadata, currentPassword);

        twoFactorRepository.disableTwoFactor(metadata.tenantId(), metadata.actorUserId());
        Instant now = clock.instant();
        auditLogWriter.append(new AuditRecord(
                UUID.randomUUID(),
                metadata.tenantId(),
                metadata.actorUserId(),
                metadata.branchId(),
                ENTITY_TYPE,
                metadata.actorUserId(),
                "TWO_FACTOR_DISABLED",
                now,
                null,
                metadata.correlationId(),
                Map.of("twoFactorEnabled", true),
                Map.of("twoFactorEnabled", false)));
    }

    @Override
    @Transactional(noRollbackFor = {InvalidCredentialsException.class, TwoFactorLockedException.class})
    public LoginResult verifyLoginChallenge(String challengeToken, String code) {
        var subject = twoFactorCrypto.parseChallengeToken(challengeToken);
        if (subject == null || code == null || code.isBlank()) {
            throw new InvalidCredentialsException();
        }

        UUID tenantId = subject.tenantId();
        UUID userId = subject.userId();
        var state = twoFactorRepository.findState(tenantId, userId)
                .orElseThrow(InvalidCredentialsException::new);
        if (!state.enabled() || state.encryptedSecret() == null) {
            throw new InvalidCredentialsException();
        }

        Instant now = clock.instant();
        if (state.lockedUntil() != null && state.lockedUntil().isAfter(now)) {
            throw new TwoFactorLockedException();
        }

        String trimmed = code.trim();
        boolean verified = false;
        if (trimmed.replaceAll("\\s+", "").matches("^\\d{6}$")) {
            String plainSecret = twoFactorCrypto.decryptSecret(state.encryptedSecret());
            Long matchedStep = twoFactorCrypto.verifyTotpCode(plainSecret, trimmed);
            if (matchedStep != null && (state.lastUsedStep() == null || matchedStep > state.lastUsedStep())) {
                twoFactorRepository.recordTotpSuccess(tenantId, userId, matchedStep);
                verified = true;
            }
        } else {
            String normalizedRecovery = normalizeRecoveryCode(trimmed);
            for (var entry : twoFactorRepository.findUnusedRecoveryCodes(tenantId, userId)) {
                if (passwordHasher.matches(normalizedRecovery, entry.codeHash())) {
                    if (twoFactorRepository.markRecoveryCodeUsed(tenantId, userId, entry.id(), now)) {
                        verified = true;
                        break;
                    }
                }
            }
        }

        if (!verified) {
            int nextAttempts = state.failedAttempts() + 1;
            Instant lockUntil = nextAttempts >= MAX_FAILED_ATTEMPTS ? now.plus(LOCK_DURATION) : null;
            twoFactorRepository.recordFailedAttempt(tenantId, userId, nextAttempts, lockUntil);
            if (lockUntil != null) {
                throw new TwoFactorLockedException();
            }
            throw new InvalidCredentialsException();
        }

        var credentials = identityRepository.findSelfCredentials(tenantId, userId)
                .orElseThrow(InvalidCredentialsException::new);
        var loginIdentity = identityRepository.findForLogin(
                tenantId,
                new com.petcare.enterprise.identity.domain.EmailAddress(credentials.email()))
                .orElseThrow(InvalidCredentialsException::new);

        UUID branchId = loginIdentity.branchId();
        Set<String> authorities = identityRepository.findEffectiveAuthorities(tenantId, userId);
        IssuedAccessToken token = accessTokenIssuer.issue(new TokenSubject(userId, tenantId, branchId, authorities));
        identityRepository.updateLastAccess(tenantId, userId, now);
        eventWriter.append(new AuthenticationEvent(
                UUID.randomUUID(),
                tenantId,
                userId,
                AuthenticationEvent.Type.LOGIN,
                AuthenticationEvent.Result.SUCCESS,
                AuthenticationEvent.Reason.AUTHENTICATED,
                now,
                correlationIdProvider.currentCorrelationId()));

        return new LoginResult(
                token.value(),
                token.expiresAt(),
                userId,
                tenantId,
                branchId,
                authorities);
    }

    private IdentityRepository.SelfUserCredentials requireVerifiedPassword(AuditMetadata metadata, String currentPassword) {
        if (currentPassword == null || currentPassword.isBlank()) {
            throw new SelfAccountValidationException("currentPassword", "Ingresa tu contraseña actual.");
        }
        var account = identityRepository.findSelfCredentials(metadata.tenantId(), metadata.actorUserId())
                .orElseThrow(UserManagementException::userNotFound);
        if (!passwordHasher.matches(currentPassword, account.passwordHash())) {
            throw new SelfAccountValidationException("currentPassword", "La contraseña actual no es correcta.");
        }
        return account;
    }

    private static String normalizeRecoveryCode(String raw) {
        return raw == null ? "" : raw.trim().toUpperCase(Locale.ROOT).replaceAll("[\\s-]+", "");
    }
}
