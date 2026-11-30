package com.petcare.enterprise.identity.application;

import java.util.Optional;

public interface AccountMediaStorage {

    void store(String storageKey, byte[] content);

    Optional<byte[]> load(String storageKey);

    void deleteQuietly(String storageKey);
}
