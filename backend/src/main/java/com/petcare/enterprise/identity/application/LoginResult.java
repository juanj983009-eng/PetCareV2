package com.petcare.enterprise.identity.application;

import java.time.Instant;
import java.util.Set;
import java.util.UUID;

public record LoginResult(
        String accessToken,
        Instant expiresAt,
        UUID userId,
        UUID tenantId,
        UUID branchId,
        Set<String> authorities,
        boolean requiresTwoFactor,
        String challengeToken) {

    public LoginResult {
        authorities = authorities == null ? Set.of() : Set.copyOf(authorities);
    }

    public LoginResult(
            String accessToken,
            Instant expiresAt,
            UUID userId,
            UUID tenantId,
            UUID branchId,
            Set<String> authorities) {
        this(accessToken, expiresAt, userId, tenantId, branchId, authorities, false, null);
    }

    public static LoginResult twoFactorChallenge(
            String challengeToken,
            Instant expiresAt,
            UUID userId,
            UUID tenantId) {
        return new LoginResult(null, expiresAt, userId, tenantId, null, Set.of(), true, challengeToken);
    }
}
