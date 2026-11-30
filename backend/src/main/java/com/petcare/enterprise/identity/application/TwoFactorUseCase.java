package com.petcare.enterprise.identity.application;

import java.time.Instant;
import java.util.List;

public interface TwoFactorUseCase {

    TwoFactorStatus status();

    TwoFactorSetupResult beginSetup(String currentPassword);

    List<String> confirmSetup(String code);

    void disable(String currentPassword);

    LoginResult verifyLoginChallenge(String challengeToken, String code);

    record TwoFactorStatus(boolean enabled, Instant enabledAt, int remainingRecoveryCodes) {
    }

    record TwoFactorSetupResult(String secret, String otpauthUri) {
    }
}
