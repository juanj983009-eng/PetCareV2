package com.petcare.enterprise.identity.application;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface TwoFactorRepository {

    Optional<TwoFactorState> findState(UUID tenantId, UUID userId);

    void savePendingSecret(UUID tenantId, UUID userId, String encryptedPendingSecret);

    void enableTwoFactor(
            UUID tenantId,
            UUID userId,
            String encryptedSecret,
            long lastUsedStep,
            Instant enabledAt,
            List<String> recoveryCodeHashes);

    void disableTwoFactor(UUID tenantId, UUID userId);

    void recordTotpSuccess(UUID tenantId, UUID userId, long matchedStep);

    List<RecoveryCodeEntry> findUnusedRecoveryCodes(UUID tenantId, UUID userId);

    boolean markRecoveryCodeUsed(UUID tenantId, UUID userId, UUID codeId, Instant usedAt);

    void recordFailedAttempt(UUID tenantId, UUID userId, int nextAttempts, Instant lockedUntil);

    int countUnusedRecoveryCodes(UUID tenantId, UUID userId);

    record TwoFactorState(
            boolean enabled,
            String encryptedSecret,
            String encryptedPendingSecret,
            Long lastUsedStep,
            int failedAttempts,
            Instant lockedUntil,
            Instant enabledAt) {
    }

    record RecoveryCodeEntry(UUID id, String codeHash) {
    }
}
