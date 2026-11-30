package com.petcare.enterprise.identity.application;

import java.util.UUID;

public interface TwoFactorCrypto {

    String generateBase32Secret();

    String encryptSecret(String plainBase32Secret);

    String decryptSecret(String encryptedSecret);

    /** Returns the matched 30-second time step if valid, or {@code null} if invalid. */
    Long verifyTotpCode(String plainBase32Secret, String code);

    String buildOtpAuthUri(String email, String plainBase32Secret);

    String generateRecoveryCode();

    IssuedAccessToken issueChallengeToken(UUID userId, UUID tenantId);

    ChallengeSubject parseChallengeToken(String challengeToken);

    record ChallengeSubject(UUID userId, UUID tenantId) {
    }
}
