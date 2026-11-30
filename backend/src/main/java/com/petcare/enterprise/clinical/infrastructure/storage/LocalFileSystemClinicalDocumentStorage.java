package com.petcare.enterprise.clinical.infrastructure.storage;

import com.petcare.enterprise.clinical.application.ClinicalDocumentSettings;
import com.petcare.enterprise.clinical.application.ClinicalDocumentStorage;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.Optional;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.stereotype.Component;

@Component
class LocalFileSystemClinicalDocumentStorage implements ClinicalDocumentStorage {

    private final Path storageRoot;

    LocalFileSystemClinicalDocumentStorage(
            @Value("${petcare.clinical.documents.storage-root:${java.io.tmpdir}/petcare-clinical-documents}") String rootPath) {
        this.storageRoot = Path.of(rootPath).toAbsolutePath().normalize();
    }

    @Override
    public void store(String storageKey, byte[] content) {
        Path target = resolveSafePath(storageKey);
        try {
            Files.createDirectories(target.getParent());
            Files.write(target, content, StandardOpenOption.CREATE_NEW);
        } catch (IOException ex) {
            throw new UncheckedIOException("No se pudo almacenar el documento clínico.", ex);
        }
    }

    @Override
    public Optional<byte[]> load(String storageKey) {
        Path target = resolveSafePath(storageKey);
        if (!Files.isRegularFile(target)) {
            return Optional.empty();
        }
        try {
            return Optional.of(Files.readAllBytes(target));
        } catch (IOException ex) {
            throw new UncheckedIOException("No se pudo leer el documento clínico.", ex);
        }
    }

    @Override
    public void deleteQuietly(String storageKey) {
        try {
            Path target = resolveSafePath(storageKey);
            Files.deleteIfExists(target);
        } catch (Exception ignored) {
            // Best-effort cleanup
        }
    }

    private Path resolveSafePath(String storageKey) {
        if (storageKey == null || storageKey.isBlank() || storageKey.contains("..")) {
            throw new IllegalArgumentException("Clave de almacenamiento inválida.");
        }
        Path resolved = storageRoot.resolve(storageKey).normalize();
        if (!resolved.startsWith(storageRoot)) {
            throw new IllegalArgumentException("Clave de almacenamiento fuera del directorio raíz.");
        }
        return resolved;
    }

    @Configuration
    static class ClinicalDocumentConfig {

        @Bean
        ClinicalDocumentSettings clinicalDocumentSettings(
                @Value("${petcare.clinical.documents.upload-enabled:false}") boolean uploadEnabled,
                @Value("${petcare.clinical.documents.max-size-bytes:10485760}") long maxSizeBytes,
                @Value("${petcare.clinical.documents.upload-rate-limit-per-minute:20}") int uploadRateLimitPerMinute) {
            return new ClinicalDocumentSettings(uploadEnabled, maxSizeBytes, uploadRateLimitPerMinute);
        }
    }
}
