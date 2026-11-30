package com.petcare.enterprise.identity.domain;

import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Valida imágenes de cuenta (foto de perfil y portada) por tamaño, extensión,
 * tipo MIME declarado y firma binaria real (JPEG, PNG, WebP).
 */
public final class AccountMediaValidator {

    private static final Map<String, Set<String>> ALLOWED_EXTENSIONS_BY_MIME = Map.of(
            "image/png", Set.of("png"),
            "image/jpeg", Set.of("jpg", "jpeg"),
            "image/webp", Set.of("webp"));

    private AccountMediaValidator() {
    }

    public static ValidatedAccountImage validate(
            String rawFilename,
            String clientContentType,
            byte[] content,
            long maxSizeBytes) {
        if (content == null || content.length == 0) {
            throw new InvalidAccountMediaException("Selecciona una imagen no vacía.");
        }
        if (content.length > maxSizeBytes) {
            long maxMb = Math.max(1, maxSizeBytes / (1024 * 1024));
            throw new InvalidAccountMediaException(
                    "La imagen supera el tamaño máximo permitido (" + maxMb + " MB).");
        }

        DetectedFormat detected = detectFormatByMagicBytes(content);

        if (rawFilename != null && !rawFilename.isBlank()) {
            String extension = extractExtension(rawFilename.trim());
            if (!extension.isEmpty() && !ALLOWED_EXTENSIONS_BY_MIME.get(detected.mimeType()).contains(extension)) {
                throw new InvalidAccountMediaException(
                        "La extensión del archivo no coincide con una imagen JPEG, PNG o WebP válida.");
            }
        }

        if (clientContentType != null && !clientContentType.isBlank()
                && !"application/octet-stream".equalsIgnoreCase(clientContentType.trim())) {
            String normalizedClientMime = clientContentType.trim().toLowerCase(Locale.ROOT);
            int semi = normalizedClientMime.indexOf(';');
            if (semi >= 0) {
                normalizedClientMime = normalizedClientMime.substring(0, semi).trim();
            }
            if ("image/jpg".equals(normalizedClientMime)) {
                normalizedClientMime = "image/jpeg";
            }
            if (!normalizedClientMime.equals(detected.mimeType())) {
                throw new InvalidAccountMediaException(
                        "El tipo de archivo declarado no coincide con el contenido real de la imagen.");
            }
        }

        return new ValidatedAccountImage(detected.mimeType(), detected.extension(), content.length);
    }

    private static DetectedFormat detectFormatByMagicBytes(byte[] data) {
        if (data.length >= 2 && data[0] == 'M' && data[1] == 'Z') {
            throw new InvalidAccountMediaException("Formato de imagen no válido; solo se permiten JPEG, PNG o WebP.");
        }
        if (data.length >= 4 && data[0] == 0x7F && data[1] == 'E' && data[2] == 'L' && data[3] == 'F') {
            throw new InvalidAccountMediaException("Formato de imagen no válido; solo se permiten JPEG, PNG o WebP.");
        }
        String headText = new String(data, 0, Math.min(data.length, 512), StandardCharsets.UTF_8)
                .trim()
                .toLowerCase(Locale.ROOT);
        if (headText.startsWith("<svg")
                || (headText.startsWith("<?xml") && headText.contains("<svg"))
                || headText.startsWith("<!doctype html")
                || headText.startsWith("<html")
                || headText.startsWith("<script")) {
            throw new InvalidAccountMediaException("No se permiten archivos SVG, HTML ni scripts.");
        }

        // PNG: 89 50 4E 47 0D 0A 1A 0A (and at least IHDR chunk header)
        if (data.length >= 24
                && (data[0] & 0xFF) == 0x89 && data[1] == 0x50 && data[2] == 0x4E && data[3] == 0x47
                && data[4] == 0x0D && data[5] == 0x0A && data[6] == 0x1A && data[7] == 0x0A
                && data[12] == 'I' && data[13] == 'H' && data[14] == 'D' && data[15] == 'R') {
            return new DetectedFormat("image/png", "png");
        }
        // JPEG: FF D8 FF
        if (data.length >= 4
                && (data[0] & 0xFF) == 0xFF && (data[1] & 0xFF) == 0xD8 && (data[2] & 0xFF) == 0xFF) {
            return new DetectedFormat("image/jpeg", "jpg");
        }
        // WEBP: RIFF....WEBP
        if (data.length >= 16
                && data[0] == 'R' && data[1] == 'I' && data[2] == 'F' && data[3] == 'F'
                && data[8] == 'W' && data[9] == 'E' && data[10] == 'B' && data[11] == 'P') {
            return new DetectedFormat("image/webp", "webp");
        }

        throw new InvalidAccountMediaException(
                "Formato no soportado; sube una imagen válida en formato JPEG, PNG o WebP.");
    }

    private static String extractExtension(String filename) {
        int dot = filename.lastIndexOf('.');
        if (dot <= 0 || dot == filename.length() - 1) {
            return "";
        }
        return filename.substring(dot + 1).toLowerCase(Locale.ROOT);
    }

    private record DetectedFormat(String mimeType, String extension) {
    }

    public record ValidatedAccountImage(String contentType, String extension, long sizeBytes) {
    }

    public static final class InvalidAccountMediaException extends RuntimeException {
        public InvalidAccountMediaException(String message) {
            super(message);
        }
    }
}
