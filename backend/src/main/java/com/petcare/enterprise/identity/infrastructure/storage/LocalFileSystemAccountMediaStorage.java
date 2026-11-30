package com.petcare.enterprise.identity.infrastructure.storage;

import com.petcare.enterprise.identity.application.AccountMediaSettings;
import com.petcare.enterprise.identity.application.AccountMediaStorage;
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
class LocalFileSystemAccountMediaStorage implements AccountMediaStorage {

    private final Path storageRoot;

    LocalFileSystemAccountMediaStorage(
            @Value("${petcare.identity.account-media.storage-root:${java.io.tmpdir}/petcare-account-media}") String rootPath) {
        this.storageRoot = Path.of(rootPath).toAbsolutePath().normalize();
    }

    @Override
    public void store(String storageKey, byte[] content) {
        Path target = resolveSafePath(storageKey);
        try {
            Files.createDirectories(target.getParent());
            Files.write(target, content, StandardOpenOption.CREATE_NEW);
        } catch (IOException ex) {
            throw new UncheckedIOException("No se pudo almacenar la imagen de cuenta.", ex);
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
            throw new UncheckedIOException("No se pudo leer la imagen de cuenta.", ex);
        }
    }

    @Override
    public void deleteQuietly(String storageKey) {
        if (storageKey == null || storageKey.isBlank()) {
            return;
        }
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
    static class AccountMediaConfig {

        @Bean
        AccountMediaSettings accountMediaSettings(
                @Value("${petcare.identity.account-media.max-size-bytes:5242880}") long maxSizeBytes) {
            return new AccountMediaSettings(maxSizeBytes);
        }
    }
}
