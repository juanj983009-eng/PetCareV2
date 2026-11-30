package com.petcare.enterprise.clinical.domain;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

public final class ClinicalDocumentValidator {

    private static final Map<String, Set<String>> ALLOWED_EXTENSIONS_BY_MIME = Map.of(
            "application/pdf", Set.of("pdf"),
            "image/png", Set.of("png"),
            "image/jpeg", Set.of("jpg", "jpeg"),
            "image/webp", Set.of("webp"));

    private ClinicalDocumentValidator() {
    }

    public static ValidatedDocument validate(
            String rawFilename,
            String clientContentType,
            byte[] content,
            long maxSizeBytes) {
        if (content == null || content.length == 0) {
            throw new InvalidDocumentException("El archivo no puede estar vacío.", false);
        }
        if (content.length > maxSizeBytes) {
            throw new InvalidDocumentException(
                    "El archivo supera el tamaño máximo permitido (" + maxSizeBytes + " bytes).", false);
        }

        String sanitizedFilename = sanitizeFilename(rawFilename);
        DetectedFormat detected = detectFormatByMagicBytes(content);

        String extension = extractExtension(sanitizedFilename);
        if (!extension.isEmpty() && !ALLOWED_EXTENSIONS_BY_MIME.get(detected.mimeType()).contains(extension)) {
            throw new InvalidDocumentException(
                    "La extensión del archivo no coincide con su contenido real.", true);
        }

        if (clientContentType != null && !clientContentType.isBlank()
                && !"application/octet-stream".equalsIgnoreCase(clientContentType.trim())) {
            String normalizedClientMime = clientContentType.trim().toLowerCase(Locale.ROOT);
            int semi = normalizedClientMime.indexOf(';');
            if (semi >= 0) {
                normalizedClientMime = normalizedClientMime.substring(0, semi).trim();
            }
            if (!normalizedClientMime.equals(detected.mimeType())) {
                throw new InvalidDocumentException(
                        "El tipo MIME declarado no coincide con el contenido real del archivo.", true);
            }
        }

        return new ValidatedDocument(
                sanitizedFilename,
                detected.mimeType(),
                detected.extension(),
                content.length,
                sha256Hex(content));
    }

    public static String sanitizeFilename(String rawFilename) {
        if (rawFilename == null || rawFilename.isBlank()) {
            throw new InvalidDocumentException("El nombre del archivo es obligatorio.", false);
        }
        if (rawFilename.indexOf('\0') >= 0) {
            throw new InvalidDocumentException("Nombre de archivo inválido.", false);
        }
        if (rawFilename.contains("..") || rawFilename.contains("/") || rawFilename.contains("\\")) {
            throw new InvalidDocumentException("El nombre del archivo contiene rutas no permitidas.", false);
        }
        String cleaned = rawFilename.trim().replaceAll("[\\r\\n\\t\\p{Cntrl}]", "_");
        if (cleaned.isEmpty() || ".".equals(cleaned) || "..".equals(cleaned)) {
            throw new InvalidDocumentException("Nombre de archivo inválido.", false);
        }
        if (cleaned.length() > 255) {
            cleaned = cleaned.substring(0, 255);
        }
        return cleaned;
    }

    private static DetectedFormat detectFormatByMagicBytes(byte[] data) {
        // Reject known executable or active markup signatures explicitly
        if (data.length >= 2 && data[0] == 'M' && data[1] == 'Z') {
            throw new InvalidDocumentException("No se permiten archivos ejecutables.", true);
        }
        if (data.length >= 4 && data[0] == 0x7F && data[1] == 'E' && data[2] == 'L' && data[3] == 'F') {
            throw new InvalidDocumentException("No se permiten archivos ejecutables.", true);
        }
        if (data.length >= 2 && data[0] == '#' && data[1] == '!') {
            throw new InvalidDocumentException("No se permiten scripts ejecutables.", true);
        }
        String headText = new String(data, 0, Math.min(data.length, 512), StandardCharsets.UTF_8)
                .trim()
                .toLowerCase(Locale.ROOT);
        if (headText.startsWith("<svg")
                || (headText.startsWith("<?xml") && headText.contains("<svg"))
                || headText.startsWith("<!doctype html")
                || headText.startsWith("<html")
                || headText.startsWith("<script")) {
            throw new InvalidDocumentException("No se permiten archivos SVG, HTML ni scripts.", true);
        }

        // PDF: %PDF-
        if (data.length >= 5
                && data[0] == 0x25 && data[1] == 0x50 && data[2] == 0x44 && data[3] == 0x46 && data[4] == 0x2D) {
            return new DetectedFormat("application/pdf", "pdf");
        }
        // PNG: 89 50 4E 47 0D 0A 1A 0A
        if (data.length >= 8
                && (data[0] & 0xFF) == 0x89 && data[1] == 0x50 && data[2] == 0x4E && data[3] == 0x47
                && data[4] == 0x0D && data[5] == 0x0A && data[6] == 0x1A && data[7] == 0x0A) {
            return new DetectedFormat("image/png", "png");
        }
        // JPEG: FF D8 FF
        if (data.length >= 3
                && (data[0] & 0xFF) == 0xFF && (data[1] & 0xFF) == 0xD8 && (data[2] & 0xFF) == 0xFF) {
            return new DetectedFormat("image/jpeg", "jpg");
        }
        // WEBP: RIFF....WEBP
        if (data.length >= 12
                && data[0] == 'R' && data[1] == 'I' && data[2] == 'F' && data[3] == 'F'
                && data[8] == 'W' && data[9] == 'E' && data[10] == 'B' && data[11] == 'P') {
            return new DetectedFormat("image/webp", "webp");
        }

        throw new InvalidDocumentException(
                "Formato de archivo no soportado; solo se permiten PDF, PNG, JPEG y WEBP válidos.", true);
    }

    private static String extractExtension(String filename) {
        int dot = filename.lastIndexOf('.');
        if (dot <= 0 || dot == filename.length() - 1) {
            return "";
        }
        return filename.substring(dot + 1).toLowerCase(Locale.ROOT);
    }

    private static String sha256Hex(byte[] content) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(content);
            StringBuilder sb = new StringBuilder(hash.length * 2);
            for (byte b : hash) {
                sb.append(Character.forDigit((b >> 4) & 0xF, 16));
                sb.append(Character.forDigit(b & 0xF, 16));
            }
            return sb.toString();
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("SHA-256 no disponible.", ex);
        }
    }

    public record ValidatedDocument(
            String sanitizedFilename,
            String contentType,
            String extension,
            long sizeBytes,
            String sha256Checksum) {
    }

    private record DetectedFormat(String mimeType, String extension) {
    }

    public static final class InvalidDocumentException extends RuntimeException {
        private final boolean unsupportedMediaType;

        public InvalidDocumentException(String message, boolean unsupportedMediaType) {
            super(message);
            this.unsupportedMediaType = unsupportedMediaType;
        }

        public boolean isUnsupportedMediaType() {
            return unsupportedMediaType;
        }
    }
}
