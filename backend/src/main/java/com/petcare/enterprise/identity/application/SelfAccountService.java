package com.petcare.enterprise.identity.application;

import com.petcare.enterprise.audit.application.AuditLogWriter;
import com.petcare.enterprise.audit.application.AuditMetadata;
import com.petcare.enterprise.audit.application.AuditMetadataProvider;
import com.petcare.enterprise.audit.application.AuditRecord;
import com.petcare.enterprise.identity.application.AuthenticatedSessionProvider.AuthenticatedSession;
import com.petcare.enterprise.identity.application.IdentityRepository.AccountMediaKind;
import com.petcare.enterprise.identity.application.IdentityRepository.SecurityActivityEvent;
import com.petcare.enterprise.identity.domain.AccountMediaValidator;
import com.petcare.enterprise.identity.domain.AccountMediaValidator.InvalidAccountMediaException;
import com.petcare.enterprise.identity.domain.AccountMediaValidator.ValidatedAccountImage;
import java.time.Clock;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class SelfAccountService implements SelfAccountUseCase {

    private static final String ENTITY_TYPE = "USER";
    private static final int MIN_PASSWORD_LENGTH = 12;
    private static final int MAX_PASSWORD_LENGTH = 200;
    private static final java.util.Set<String> ALLOWED_COVER_PRESETS = java.util.Set.of(
            "azul-petcare",
            "oceano-clinico",
            "lima-fresca",
            "aurora-suave");

    private final IdentityRepository identityRepository;
    private final PasswordHasher passwordHasher;
    private final AuthenticatedSessionProvider sessionProvider;
    private final AuditMetadataProvider auditMetadataProvider;
    private final AuditLogWriter auditLogWriter;
    private final AccountMediaStorage mediaStorage;
    private final AccountMediaSettings mediaSettings;
    private final Clock clock;

    SelfAccountService(
            IdentityRepository identityRepository,
            PasswordHasher passwordHasher,
            AuthenticatedSessionProvider sessionProvider,
            AuditMetadataProvider auditMetadataProvider,
            AuditLogWriter auditLogWriter,
            AccountMediaStorage mediaStorage,
            AccountMediaSettings mediaSettings,
            Clock clock) {
        this.identityRepository = Objects.requireNonNull(identityRepository);
        this.passwordHasher = Objects.requireNonNull(passwordHasher);
        this.sessionProvider = Objects.requireNonNull(sessionProvider);
        this.auditMetadataProvider = Objects.requireNonNull(auditMetadataProvider);
        this.auditLogWriter = Objects.requireNonNull(auditLogWriter);
        this.mediaStorage = Objects.requireNonNull(mediaStorage);
        this.mediaSettings = Objects.requireNonNull(mediaSettings);
        this.clock = Objects.requireNonNull(clock);
    }

    @Override
    @Transactional
    public AuthenticatedSession updateOwnProfile(UpdateOwnProfileCommand command) {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        String firstName = normalizeName(command == null ? null : command.firstName(), "firstName", "El nombre es obligatorio.");
        String lastName = normalizeName(command == null ? null : command.lastName(), "lastName", "El apellido es obligatorio.");

        var current = identityRepository.findSelfCredentials(metadata.tenantId(), metadata.actorUserId())
                .orElseThrow(UserManagementException::userNotFound);

        int updated = identityRepository.updateOwnProfile(
                metadata.tenantId(),
                metadata.actorUserId(),
                firstName,
                lastName,
                clock.instant());
        if (updated != 1) {
            throw UserManagementException.userNotFound();
        }

        auditLogWriter.append(new AuditRecord(
                UUID.randomUUID(),
                metadata.tenantId(),
                metadata.actorUserId(),
                metadata.branchId(),
                ENTITY_TYPE,
                metadata.actorUserId(),
                "OWN_PROFILE_UPDATED",
                clock.instant(),
                null,
                metadata.correlationId(),
                Map.of("firstName", current.firstName(), "lastName", current.lastName()),
                Map.of("firstName", firstName, "lastName", lastName)));

        return sessionProvider.requireSession();
    }

    @Override
    @Transactional
    public AuthenticatedSession updateOwnCoverPreset(String coverPreset) {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        String normalized = coverPreset == null ? "" : coverPreset.trim().toLowerCase(java.util.Locale.ROOT);
        if (!ALLOWED_COVER_PRESETS.contains(normalized)) {
            throw new SelfAccountValidationException("coverPreset", "La portada seleccionada no es válida.");
        }
        var previousCover = identityRepository.findOwnMedia(metadata.tenantId(), metadata.actorUserId(), AccountMediaKind.COVER);
        int updated = identityRepository.updateOwnCoverPreset(metadata.tenantId(), metadata.actorUserId(), normalized);
        if (updated != 1) {
            throw UserManagementException.userNotFound();
        }
        previousCover.ifPresent(prev -> mediaStorage.deleteQuietly(prev.storageKey()));
        return sessionProvider.requireSession();
    }

    @Override
    @Transactional
    public AuthenticatedSession uploadOwnAvatar(UploadAccountImageCommand command) {
        return uploadOwnMedia(command, AccountMediaKind.AVATAR, "avatar");
    }

    @Override
    @Transactional
    public AuthenticatedSession removeOwnAvatar() {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        var previous = identityRepository.findOwnMedia(metadata.tenantId(), metadata.actorUserId(), AccountMediaKind.AVATAR);
        int updated = identityRepository.clearOwnAvatar(metadata.tenantId(), metadata.actorUserId());
        if (updated != 1) {
            throw UserManagementException.userNotFound();
        }
        previous.ifPresent(prev -> mediaStorage.deleteQuietly(prev.storageKey()));
        auditLogWriter.append(new AuditRecord(
                UUID.randomUUID(),
                metadata.tenantId(),
                metadata.actorUserId(),
                metadata.branchId(),
                ENTITY_TYPE,
                metadata.actorUserId(),
                "OWN_AVATAR_REMOVED",
                clock.instant(),
                null,
                metadata.correlationId(),
                previous.map(prev -> Map.<String, Object>of("hadAvatar", true, "contentType", prev.contentType())).orElse(Map.of("hadAvatar", false)),
                Map.of("hasAvatar", false)));
        return sessionProvider.requireSession();
    }

    @Override
    @Transactional(readOnly = true)
    public LoadedAccountImage loadOwnAvatar() {
        return loadOwnMedia(AccountMediaKind.AVATAR);
    }

    @Override
    @Transactional
    public AuthenticatedSession uploadOwnCoverImage(UploadAccountImageCommand command) {
        return uploadOwnMedia(command, AccountMediaKind.COVER, "cover");
    }

    @Override
    @Transactional
    public AuthenticatedSession removeOwnCover() {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        var previous = identityRepository.findOwnMedia(metadata.tenantId(), metadata.actorUserId(), AccountMediaKind.COVER);
        int updated = identityRepository.clearOwnCover(metadata.tenantId(), metadata.actorUserId());
        if (updated != 1) {
            throw UserManagementException.userNotFound();
        }
        previous.ifPresent(prev -> mediaStorage.deleteQuietly(prev.storageKey()));
        auditLogWriter.append(new AuditRecord(
                UUID.randomUUID(),
                metadata.tenantId(),
                metadata.actorUserId(),
                metadata.branchId(),
                ENTITY_TYPE,
                metadata.actorUserId(),
                "OWN_COVER_RESET",
                clock.instant(),
                null,
                metadata.correlationId(),
                previous.map(prev -> Map.<String, Object>of("hadCustomCover", true, "contentType", prev.contentType())).orElse(Map.of("hadCustomCover", false)),
                Map.of("hasCustomCover", false, "coverPreset", "azul-petcare")));
        return sessionProvider.requireSession();
    }

    @Override
    @Transactional(readOnly = true)
    public LoadedAccountImage loadOwnCoverImage() {
        return loadOwnMedia(AccountMediaKind.COVER);
    }

    private AuthenticatedSession uploadOwnMedia(
            UploadAccountImageCommand command,
            AccountMediaKind kind,
            String fieldName) {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        ValidatedAccountImage validated;
        try {
            validated = AccountMediaValidator.validate(
                    command == null ? null : command.originalFilename(),
                    command == null ? null : command.contentType(),
                    command == null ? null : command.content(),
                    mediaSettings.maxSizeBytes());
        } catch (InvalidAccountMediaException ex) {
            throw new SelfAccountValidationException(fieldName, ex.getMessage());
        }

        String folder = kind == AccountMediaKind.AVATAR ? "avatar" : "cover";
        String storageKey = "tenants/" + metadata.tenantId()
                + "/users/" + metadata.actorUserId()
                + "/" + folder + "/" + UUID.randomUUID() + "." + validated.extension();

        var previous = identityRepository.findOwnMedia(metadata.tenantId(), metadata.actorUserId(), kind);
        mediaStorage.store(storageKey, command.content());
        try {
            int updated = kind == AccountMediaKind.AVATAR
                    ? identityRepository.updateOwnAvatar(metadata.tenantId(), metadata.actorUserId(), storageKey, validated.contentType())
                    : identityRepository.updateOwnCustomCover(metadata.tenantId(), metadata.actorUserId(), storageKey, validated.contentType());
            if (updated != 1) {
                mediaStorage.deleteQuietly(storageKey);
                throw UserManagementException.userNotFound();
            }
        } catch (RuntimeException ex) {
            mediaStorage.deleteQuietly(storageKey);
            throw ex;
        }
        previous.ifPresent(prev -> mediaStorage.deleteQuietly(prev.storageKey()));

        String action = kind == AccountMediaKind.AVATAR ? "OWN_AVATAR_UPDATED" : "OWN_COVER_IMAGE_UPDATED";
        auditLogWriter.append(new AuditRecord(
                UUID.randomUUID(),
                metadata.tenantId(),
                metadata.actorUserId(),
                metadata.branchId(),
                ENTITY_TYPE,
                metadata.actorUserId(),
                action,
                clock.instant(),
                null,
                metadata.correlationId(),
                previous.map(prev -> Map.<String, Object>of("contentType", prev.contentType())).orElse(Map.of()),
                Map.of("contentType", validated.contentType(), "sizeBytes", validated.sizeBytes())));

        return sessionProvider.requireSession();
    }

    private LoadedAccountImage loadOwnMedia(AccountMediaKind kind) {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        var stored = identityRepository.findOwnMedia(metadata.tenantId(), metadata.actorUserId(), kind)
                .orElseThrow(UserManagementException::userNotFound);
        byte[] content = mediaStorage.load(stored.storageKey())
                .orElseThrow(UserManagementException::userNotFound);
        return new LoadedAccountImage(stored.contentType(), content);
    }

    @Override
    @Transactional
    public void changeOwnPassword(ChangeOwnPasswordCommand command) {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        String currentPassword = command == null ? null : command.currentPassword();
        String newPassword = command == null ? null : command.newPassword();
        String confirmPassword = command == null ? null : command.confirmPassword();

        if (currentPassword == null || currentPassword.isBlank()) {
            throw new SelfAccountValidationException("currentPassword", "Ingresa tu contraseña actual.");
        }
        if (newPassword == null || newPassword.isBlank()
                || newPassword.length() < MIN_PASSWORD_LENGTH
                || newPassword.length() > MAX_PASSWORD_LENGTH) {
            throw new SelfAccountValidationException(
                    "newPassword",
                    "La nueva contraseña debe tener entre 12 y 200 caracteres.");
        }
        if (!Objects.equals(newPassword, confirmPassword)) {
            throw new SelfAccountValidationException(
                    "confirmPassword",
                    "La confirmación no coincide con la nueva contraseña.");
        }

        var account = identityRepository.findSelfCredentials(metadata.tenantId(), metadata.actorUserId())
                .orElseThrow(UserManagementException::userNotFound);

        if (!passwordHasher.matches(currentPassword, account.passwordHash())) {
            throw new SelfAccountValidationException(
                    "currentPassword",
                    "La contraseña actual no es correcta.");
        }
        if (passwordHasher.matches(newPassword, account.passwordHash())) {
            throw new SelfAccountValidationException(
                    "newPassword",
                    "La nueva contraseña debe ser distinta de la actual.");
        }

        String nextHash = passwordHasher.hash(newPassword);
        int updated = identityRepository.updateOwnPasswordHash(
                metadata.tenantId(),
                metadata.actorUserId(),
                nextHash,
                clock.instant());
        if (updated != 1) {
            throw UserManagementException.userNotFound();
        }

        auditLogWriter.append(new AuditRecord(
                UUID.randomUUID(),
                metadata.tenantId(),
                metadata.actorUserId(),
                metadata.branchId(),
                ENTITY_TYPE,
                metadata.actorUserId(),
                "OWN_PASSWORD_CHANGED",
                clock.instant(),
                null,
                metadata.correlationId(),
                Map.of(),
                Map.of("passwordUpdated", true)));
    }

    @Override
    @Transactional(readOnly = true)
    public List<SecurityActivityEvent> listOwnSecurityActivity() {
        AuditMetadata metadata = auditMetadataProvider.requireTenantMetadata();
        return identityRepository.findRecentSecurityActivity(metadata.tenantId(), metadata.actorUserId(), 20);
    }

    private static String normalizeName(String raw, String field, String emptyMessage) {
        if (raw == null || raw.trim().isEmpty()) {
            throw new SelfAccountValidationException(field, emptyMessage);
        }
        String trimmed = raw.trim();
        if (trimmed.length() > 100) {
            throw new SelfAccountValidationException(field, "No puede superar los 100 caracteres.");
        }
        return trimmed;
    }
}
