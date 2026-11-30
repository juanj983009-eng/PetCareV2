package com.petcare.enterprise.clinical.application;

import java.util.Optional;

public interface ClinicalDocumentStorage {

    void store(String storageKey, byte[] content);

    Optional<byte[]> load(String storageKey);

    void deleteQuietly(String storageKey);
}
