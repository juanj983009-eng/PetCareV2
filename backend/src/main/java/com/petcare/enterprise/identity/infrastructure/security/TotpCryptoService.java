package com.petcare.enterprise.identity.infrastructure.security;

import com.petcare.enterprise.identity.application.IssuedAccessToken;
import com.petcare.enterprise.identity.application.TwoFactorCrypto;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.security.oauth2.jwt.JwtException;
import org.springframework.stereotype.Component;

@Component
final class TotpCryptoService implements TwoFactorCrypto {

    private static final String BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    private static final String RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private static final int TOTP_PERIOD_SECONDS = 30;
    private static final int TOTP_DIGITS = 6;
    private static final int GCM_IV_LENGTH = 12;
    private static final int GCM_TAG_BITS = 128;
    private static final Duration CHALLENGE_TTL = Duration.ofMinutes(5);

    private final SecureRandom random = new SecureRandom();
    private final SecretKey encryptionKey;
    private final JwtEncoder jwtEncoder;
    private final JwtDecoder jwtDecoder;
    private final JwtProperties jwtProperties;
    private final Clock clock;

    TotpCryptoService(
            JwtProperties jwtProperties,
            JwtEncoder jwtEncoder,
            JwtDecoder jwtDecoder,
            Clock clock) {
        this.jwtProperties = jwtProperties;
        this.jwtEncoder = jwtEncoder;
        this.jwtDecoder = jwtDecoder;
        this.clock = clock;
        this.encryptionKey = deriveAesKey(jwtProperties.secret());
    }

    @Override
    public String generateBase32Secret() {
        byte[] bytes = new byte[20];
        random.nextBytes(bytes);
        return encodeBase32(bytes);
    }

    @Override
    public String encryptSecret(String plainBase32Secret) {
        try {
            byte[] iv = new byte[GCM_IV_LENGTH];
            random.nextBytes(iv);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, encryptionKey, new GCMParameterSpec(GCM_TAG_BITS, iv));
            byte[] encrypted = cipher.doFinal(plainBase32Secret.getBytes(StandardCharsets.UTF_8));
            byte[] combined = new byte[iv.length + encrypted.length];
            System.arraycopy(iv, 0, combined, 0, iv.length);
            System.arraycopy(encrypted, 0, combined, iv.length, encrypted.length);
            return java.util.Base64.getEncoder().encodeToString(combined);
        } catch (GeneralSecurityException exception) {
            throw new IllegalStateException("Failed to encrypt TOTP secret", exception);
        }
    }

    @Override
    public String decryptSecret(String encryptedSecret) {
        try {
            byte[] combined = java.util.Base64.getDecoder().decode(encryptedSecret);
            byte[] iv = new byte[GCM_IV_LENGTH];
            byte[] ciphertext = new byte[combined.length - GCM_IV_LENGTH];
            System.arraycopy(combined, 0, iv, 0, GCM_IV_LENGTH);
            System.arraycopy(combined, GCM_IV_LENGTH, ciphertext, 0, ciphertext.length);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, encryptionKey, new GCMParameterSpec(GCM_TAG_BITS, iv));
            return new String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8);
        } catch (GeneralSecurityException | IllegalArgumentException exception) {
            throw new IllegalStateException("Failed to decrypt TOTP secret", exception);
        }
    }

    @Override
    public Long verifyTotpCode(String plainBase32Secret, String code) {
        if (plainBase32Secret == null || code == null) {
            return null;
        }
        String normalized = code.replaceAll("\\s+", "");
        if (!normalized.matches("^\\d{6}$")) {
            return null;
        }
        byte[] keyBytes = decodeBase32(plainBase32Secret);
        long currentStep = clock.instant().getEpochSecond() / TOTP_PERIOD_SECONDS;
        for (long offset = -1; offset <= 1; offset++) {
            long step = currentStep + offset;
            if (step < 0) continue;
            String expected = generateTotpForStep(keyBytes, step);
            if (MessageDigest.isEqual(
                    expected.getBytes(StandardCharsets.US_ASCII),
                    normalized.getBytes(StandardCharsets.US_ASCII))) {
                return step;
            }
        }
        return null;
    }

    @Override
    public String buildOtpAuthUri(String email, String plainBase32Secret) {
        String encodedLabel = java.net.URLEncoder.encode("PetCare:" + email, StandardCharsets.UTF_8).replace("+", "%20");
        return "otpauth://totp/" + encodedLabel
                + "?secret=" + plainBase32Secret
                + "&issuer=PetCare&algorithm=SHA1&digits=6&period=30";
    }

    @Override
    public String generateRecoveryCode() {
        StringBuilder sb = new StringBuilder(9);
        for (int i = 0; i < 8; i++) {
            if (i == 4) {
                sb.append('-');
            }
            sb.append(RECOVERY_ALPHABET.charAt(random.nextInt(RECOVERY_ALPHABET.length())));
        }
        return sb.toString();
    }

    @Override
    public IssuedAccessToken issueChallengeToken(UUID userId, UUID tenantId) {
        Instant now = clock.instant();
        Instant expiresAt = now.plus(CHALLENGE_TTL);
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer(jwtProperties.issuer())
                .subject(userId.toString())
                .issuedAt(now)
                .expiresAt(expiresAt)
                .id(UUID.randomUUID().toString())
                .claim(JwtTokenService.USER_ID, userId.toString())
                .claim(JwtTokenService.TENANT_ID, tenantId.toString())
                .claim(JwtTokenService.PURPOSE, JwtTokenService.PURPOSE_2FA_CHALLENGE)
                .build();
        String token = jwtEncoder.encode(JwtEncoderParameters.from(
                JwsHeader.with(MacAlgorithm.HS256).build(),
                claims)).getTokenValue();
        return new IssuedAccessToken(token, expiresAt);
    }

    @Override
    public ChallengeSubject parseChallengeToken(String challengeToken) {
        if (challengeToken == null || challengeToken.isBlank()) {
            return null;
        }
        try {
            Jwt jwt = jwtDecoder.decode(challengeToken);
            if (!JwtTokenService.PURPOSE_2FA_CHALLENGE.equals(jwt.getClaimAsString(JwtTokenService.PURPOSE))) {
                return null;
            }
            UUID userId = UUID.fromString(jwt.getClaimAsString(JwtTokenService.USER_ID));
            UUID tenantId = UUID.fromString(jwt.getClaimAsString(JwtTokenService.TENANT_ID));
            if (!userId.toString().equals(jwt.getSubject())) {
                return null;
            }
            return new ChallengeSubject(userId, tenantId);
        } catch (JwtException | IllegalArgumentException exception) {
            return null;
        }
    }

    private static SecretKey deriveAesKey(String rawSecret) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] keyBytes = digest.digest(rawSecret.getBytes(StandardCharsets.UTF_8));
            return new SecretKeySpec(keyBytes, "AES");
        } catch (GeneralSecurityException exception) {
            throw new IllegalStateException("SHA-256 unavailable", exception);
        }
    }

    private static String generateTotpForStep(byte[] key, long step) {
        try {
            byte[] data = ByteBuffer.allocate(8).putLong(step).array();
            Mac mac = Mac.getInstance("HmacSHA1");
            mac.init(new SecretKeySpec(key, "HmacSHA1"));
            byte[] hash = mac.doFinal(data);
            int offset = hash[hash.length - 1] & 0x0F;
            int binary = ((hash[offset] & 0x7F) << 24)
                    | ((hash[offset + 1] & 0xFF) << 16)
                    | ((hash[offset + 2] & 0xFF) << 8)
                    | (hash[offset + 3] & 0xFF);
            int otp = binary % 1_000_000;
            return String.format("%0" + TOTP_DIGITS + "d", otp);
        } catch (GeneralSecurityException exception) {
            throw new IllegalStateException("HmacSHA1 unavailable", exception);
        }
    }

    private static String encodeBase32(byte[] data) {
        StringBuilder result = new StringBuilder();
        int buffer = 0;
        int bitsLeft = 0;
        for (byte b : data) {
            buffer = (buffer << 8) | (b & 0xFF);
            bitsLeft += 8;
            while (bitsLeft >= 5) {
                result.append(BASE32_ALPHABET.charAt((buffer >> (bitsLeft - 5)) & 0x1F));
                bitsLeft -= 5;
            }
        }
        if (bitsLeft > 0) {
            result.append(BASE32_ALPHABET.charAt((buffer << (5 - bitsLeft)) & 0x1F));
        }
        return result.toString();
    }

    private static byte[] decodeBase32(String base32) {
        String clean = base32.trim().toUpperCase().replace("=", "");
        byte[] out = new byte[(clean.length() * 5) / 8];
        int buffer = 0;
        int bitsLeft = 0;
        int idx = 0;
        for (int i = 0; i < clean.length(); i++) {
            int val = BASE32_ALPHABET.indexOf(clean.charAt(i));
            if (val < 0) {
                throw new IllegalArgumentException("Invalid Base32 char");
            }
            buffer = (buffer << 5) | val;
            bitsLeft += 5;
            if (bitsLeft >= 8) {
                out[idx++] = (byte) ((buffer >> (bitsLeft - 8)) & 0xFF);
                bitsLeft -= 8;
            }
        }
        return out;
    }
}
