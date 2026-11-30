package com.petcare.enterprise.identity.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.petcare.enterprise.identity.application.TwoFactorCrypto;
import com.petcare.enterprise.test.PostgreSqlIntegrationTest;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
class SelfAccountIntegrationTest extends PostgreSqlIntegrationTest {

    private static final String LOGIN = "/api/v1/auth/login";
    private static final String PROFILE = "/api/v1/auth/profile";
    private static final String CHANGE_PASSWORD = "/api/v1/auth/change-password";
    private static final String INITIAL_PASSWORD = "Fictional-Password-123!";
    private static final String NEW_PASSWORD = "Updated-Fictional-456!";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private TwoFactorCrypto twoFactorCrypto;

    @Test
    void rejectsUnauthenticatedProfileAndPasswordRequests() throws Exception {
        mockMvc.perform(put(PROFILE)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "firstName", "Ana",
                                "lastName", "Demo"))))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHORIZED"));

        mockMvc.perform(post(CHANGE_PASSWORD)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "currentPassword", INITIAL_PASSWORD,
                                "newPassword", NEW_PASSWORD,
                                "confirmPassword", NEW_PASSWORD))))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHORIZED"));

        mockMvc.perform(get("/api/v1/auth/security-activity"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHORIZED"));
    }

    @Test
    void returnsOwnSecurityActivityIsolatedFromOtherUsersAndClinics() throws Exception {
        Fixture primary = insertFictionalUser("act-a", "act.a@petcare.test");
        Fixture sameClinicOtherUser = insertAdditionalUserInTenant(primary.tenantId(), primary.branchId(), "act.same@petcare.test");
        Fixture otherClinicUser = insertFictionalUser("act-b", "act.b@petcare.test");

        String otherClinicToken = loginAndGetToken(otherClinicUser.slug(), otherClinicUser.email(), INITIAL_PASSWORD);
        mockMvc.perform(put(PROFILE)
                        .header("Authorization", "Bearer " + otherClinicToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("firstName", "Otro", "lastName", "Tenant"))))
                .andExpect(status().isOk());

        String sameClinicToken = loginAndGetToken(primary.slug(), sameClinicOtherUser.email(), INITIAL_PASSWORD);
        mockMvc.perform(put(PROFILE)
                        .header("Authorization", "Bearer " + sameClinicToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("firstName", "Otro", "lastName", "Usuario"))))
                .andExpect(status().isOk());

        String primaryToken = loginAndGetToken(primary.slug(), primary.email(), INITIAL_PASSWORD);
        mockMvc.perform(put(PROFILE)
                        .header("Authorization", "Bearer " + primaryToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("firstName", "Camila", "lastName", "Demo"))))
                .andExpect(status().isOk());

        MvcResult activityResult = mockMvc.perform(get("/api/v1/auth/security-activity")
                        .header("Authorization", "Bearer " + primaryToken))
                .andExpect(status().isOk())
                .andReturn();

        JsonNode events = objectMapper.readTree(activityResult.getResponse().getContentAsString());
        assertThat(events.isArray()).isTrue();
        assertThat(events.size()).isEqualTo(2);
        assertThat(events.get(0).get("eventType").asText()).isEqualTo("OWN_PROFILE_UPDATED");
        assertThat(events.get(1).get("eventType").asText()).isEqualTo("LOGIN_SUCCESS");
    }

    @Test
    void twoFactorLifecycleRejectsReplayAndRateLimitsAndSupportsRecoveryAndDisable() throws Exception {
        Fixture user = insertFictionalUser("self-2fa", "totp.fictional@petcare.test");
        String accessToken = loginAndGetToken(user.slug(), user.email(), INITIAL_PASSWORD);

        // Wrong password rejected on setup
        mockMvc.perform(post("/api/v1/auth/2fa/setup")
                        .header("Authorization", "Bearer " + accessToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("currentPassword", "Wrong-Pass!"))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors[0].field").value("currentPassword"));

        // Begin setup returns secret & otpauthUri, status still disabled
        MvcResult setupRes = mockMvc.perform(post("/api/v1/auth/2fa/setup")
                        .header("Authorization", "Bearer " + accessToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("currentPassword", INITIAL_PASSWORD))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.secret").isString())
                .andExpect(jsonPath("$.otpauthUri").isString())
                .andReturn();
        String plainSecret = objectMapper.readTree(setupRes.getResponse().getContentAsString()).get("secret").asText();

        mockMvc.perform(get("/api/v1/auth/2fa/status")
                        .header("Authorization", "Bearer " + accessToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.enabled").value(false));

        // Invalid TOTP rejected on confirm
        mockMvc.perform(post("/api/v1/auth/2fa/confirm")
                        .header("Authorization", "Bearer " + accessToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("code", "000000"))))
                .andExpect(status().isBadRequest());

        // Valid TOTP confirms and returns 8 one-time recovery codes
        long step1 = (Instant.now().getEpochSecond() / 30L) - 1L;
        String confirmCode = computeTotp(plainSecret, step1);
        MvcResult confirmRes = mockMvc.perform(post("/api/v1/auth/2fa/confirm")
                        .header("Authorization", "Bearer " + accessToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("code", confirmCode))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.recoveryCodes.length()").value(8))
                .andReturn();
        List<String> recoveryCodes = objectMapper.convertValue(
                objectMapper.readTree(confirmRes.getResponse().getContentAsString()).get("recoveryCodes"),
                objectMapper.getTypeFactory().constructCollectionType(List.class, String.class));

        // Login now requires 2FA and does NOT issue accessToken yet
        MvcResult challengeRes = mockMvc.perform(post(LOGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "clinicSlug", user.slug(),
                                "email", user.email(),
                                "password", INITIAL_PASSWORD))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.requiresTwoFactor").value(true))
                .andExpect(jsonPath("$.accessToken").doesNotExist())
                .andExpect(jsonPath("$.challengeToken").isString())
                .andReturn();
        String challengeToken = objectMapper.readTree(challengeRes.getResponse().getContentAsString()).get("challengeToken").asText();

        // Challenge token cannot be used as Bearer token on protected endpoints
        mockMvc.perform(get("/api/v1/auth/session")
                        .header("Authorization", "Bearer " + challengeToken))
                .andExpect(status().isUnauthorized());

        // Reusing already accepted TOTP code (step1) is rejected
        mockMvc.perform(post("/api/v1/auth/login/verify-2fa")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "challengeToken", challengeToken,
                                "code", confirmCode))))
                .andExpect(status().isUnauthorized());

        // Valid TOTP code at current step issues accessToken
        long step2 = Instant.now().getEpochSecond() / 30L;
        if (step2 <= step1) step2 = step1 + 1;
        String loginTotp = computeTotp(plainSecret, step2);
        mockMvc.perform(post("/api/v1/auth/login/verify-2fa")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "challengeToken", challengeToken,
                                "code", loginTotp))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isString())
                .andExpect(jsonPath("$.requiresTwoFactor").value(false));

        // Recovery code works once and cannot be reused
        String recovery = recoveryCodes.get(0);
        mockMvc.perform(post("/api/v1/auth/login/verify-2fa")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "challengeToken", challengeToken,
                                "code", recovery))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isString());

        mockMvc.perform(post("/api/v1/auth/login/verify-2fa")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "challengeToken", challengeToken,
                                "code", recovery))))
                .andExpect(status().isUnauthorized());

        // 5 failed attempts trigger rate limit (429) (1st failed attempt was the reused recovery code above)
        for (int i = 0; i < 3; i++) {
            mockMvc.perform(post("/api/v1/auth/login/verify-2fa")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(Map.of(
                                    "challengeToken", challengeToken,
                                    "code", "999999"))))
                    .andExpect(status().isUnauthorized());
        }
        mockMvc.perform(post("/api/v1/auth/login/verify-2fa")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "challengeToken", challengeToken,
                                "code", "999999"))))
                .andExpect(status().isTooManyRequests());

        // Disable 2FA with current password and verify normal login works again
        mockMvc.perform(post("/api/v1/auth/2fa/disable")
                        .header("Authorization", "Bearer " + accessToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("currentPassword", INITIAL_PASSWORD))))
                .andExpect(status().isNoContent());

        mockMvc.perform(post(LOGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "clinicSlug", user.slug(),
                                "email", user.email(),
                                "password", INITIAL_PASSWORD))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.requiresTwoFactor").value(false))
                .andExpect(jsonPath("$.accessToken").isString());

        // Audit contains TWO_FACTOR_ENABLED & TWO_FACTOR_DISABLED without secrets or recovery codes
        String auditCombined = String.join("|", jdbcTemplate.queryForList("""
                SELECT action || ':' || new_data::text
                  FROM audit_entries
                 WHERE tenant_id = ? AND entity_id = ?
                   AND action IN ('TWO_FACTOR_ENABLED', 'TWO_FACTOR_DISABLED')
                ORDER BY occurred_at
                """, String.class, user.tenantId(), user.userId()));
        assertThat(auditCombined).contains("TWO_FACTOR_ENABLED", "TWO_FACTOR_DISABLED");
        assertThat(auditCombined).doesNotContain(plainSecret, recovery);
    }

    private static String computeTotp(String base32Secret, long step) throws Exception {
        String alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
        String clean = base32Secret.trim().toUpperCase();
        byte[] key = new byte[(clean.length() * 5) / 8];
        int buffer = 0, bits = 0, idx = 0;
        for (int i = 0; i < clean.length(); i++) {
            buffer = (buffer << 5) | alphabet.indexOf(clean.charAt(i));
            bits += 5;
            if (bits >= 8) {
                key[idx++] = (byte) ((buffer >> (bits - 8)) & 0xFF);
                bits -= 8;
            }
        }
        byte[] data = ByteBuffer.allocate(8).putLong(step).array();
        Mac mac = Mac.getInstance("HmacSHA1");
        mac.init(new SecretKeySpec(key, "HmacSHA1"));
        byte[] hash = mac.doFinal(data);
        int offset = hash[hash.length - 1] & 0x0F;
        int binary = ((hash[offset] & 0x7F) << 24)
                | ((hash[offset + 1] & 0xFF) << 16)
                | ((hash[offset + 2] & 0xFF) << 8)
                | (hash[offset + 3] & 0xFF);
        return String.format("%06d", binary % 1_000_000);
    }

    @Test
    void updatesOnlyOwnProfileAndWritesAudit() throws Exception {
        Fixture primary = insertFictionalUser("self-prof-a", "alex.fictional@petcare.test");
        Fixture bystander = insertFictionalUser("self-prof-b", "other.fictional@petcare.test");

        String token = loginAndGetToken(primary.slug(), primary.email(), INITIAL_PASSWORD);

        // Extra identity fields are rejected by strict JSON contract
        mockMvc.perform(put(PROFILE)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "userId", bystander.userId().toString(),
                                "tenantId", bystander.tenantId().toString(),
                                "firstName", "Valeria",
                                "lastName", "Mendoza"))))
                .andExpect(status().isBadRequest());

        mockMvc.perform(put(PROFILE)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "firstName", "Valeria",
                                "lastName", "Mendoza"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.userId").value(primary.userId().toString()))
                .andExpect(jsonPath("$.tenantId").value(primary.tenantId().toString()))
                .andExpect(jsonPath("$.profile.firstName").value("Valeria"))
                .andExpect(jsonPath("$.profile.lastName").value("Mendoza"))
                .andExpect(jsonPath("$.profile.displayName").value("Valeria Mendoza"));

        Map<String, Object> primaryRow = jdbcTemplate.queryForMap(
                "SELECT first_name, last_name FROM users WHERE id = ?",
                primary.userId());
        assertThat(primaryRow.get("first_name")).isEqualTo("Valeria");
        assertThat(primaryRow.get("last_name")).isEqualTo("Mendoza");

        Map<String, Object> bystanderRow = jdbcTemplate.queryForMap(
                "SELECT first_name, last_name FROM users WHERE id = ?",
                bystander.userId());
        assertThat(bystanderRow.get("first_name")).isEqualTo("Alex");
        assertThat(bystanderRow.get("last_name")).isEqualTo("Fictional");

        Integer auditCount = jdbcTemplate.queryForObject(
                "SELECT count(*) FROM audit_entries WHERE tenant_id = ? AND entity_id = ? AND action = 'OWN_PROFILE_UPDATED'",
                Integer.class,
                primary.tenantId(),
                primary.userId());
        assertThat(auditCount).isEqualTo(1);

        // Cover preset persists across session reload
        mockMvc.perform(put("/api/v1/auth/profile/cover")
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("coverPreset", "lima-fresca"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.profile.coverPreset").value("lima-fresca"));

        mockMvc.perform(get("/api/v1/auth/session")
                        .header("Authorization", "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.profile.coverPreset").value("lima-fresca"));
    }

    @Test
    void rejectsWrongCurrentPasswordThenUpdatesHashAuditsAndAllowsLoginWithNewPassword() throws Exception {
        Fixture user = insertFictionalUser("self-pwd", "pwd.fictional@petcare.test");
        String token = loginAndGetToken(user.slug(), user.email(), INITIAL_PASSWORD);

        mockMvc.perform(post(CHANGE_PASSWORD)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "currentPassword", "Wrong-Current-Password!",
                                "newPassword", NEW_PASSWORD,
                                "confirmPassword", NEW_PASSWORD))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("currentPassword"));

        mockMvc.perform(post(CHANGE_PASSWORD)
                        .header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "currentPassword", INITIAL_PASSWORD,
                                "newPassword", NEW_PASSWORD,
                                "confirmPassword", NEW_PASSWORD))))
                .andExpect(status().isNoContent());

        // Old password must now be rejected on login
        mockMvc.perform(post(LOGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "clinicSlug", user.slug(),
                                "email", user.email(),
                                "password", INITIAL_PASSWORD))))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("INVALID_CREDENTIALS"));

        // New password must succeed on login
        mockMvc.perform(post(LOGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "clinicSlug", user.slug(),
                                "email", user.email(),
                                "password", NEW_PASSWORD))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.accessToken").isString());

        Map<String, Object> auditRow = jdbcTemplate.queryForMap(
                """
                SELECT action, old_data::text AS old_json, new_data::text AS new_json
                FROM audit_entries
                WHERE tenant_id = ? AND entity_id = ? AND action = 'OWN_PASSWORD_CHANGED'
                """,
                user.tenantId(),
                user.userId());
        assertThat(auditRow.get("action")).isEqualTo("OWN_PASSWORD_CHANGED");
        String combinedAudit = String.valueOf(auditRow.get("old_json")) + String.valueOf(auditRow.get("new_json"));
        assertThat(combinedAudit).doesNotContain(INITIAL_PASSWORD, NEW_PASSWORD, "$2a$", "$2b$", token);
    }

    @Test
    void uploadsValidatesPersistsAndIsolatesOwnAvatarAndCoverImages() throws Exception {
        Fixture userA = insertFictionalUser("media-a", "media.a@petcare.test");
        Fixture userB = insertFictionalUser("media-b", "media.b@petcare.test");

        String tokenA = loginAndGetToken(userA.slug(), userA.email(), INITIAL_PASSWORD);
        String tokenB = loginAndGetToken(userB.slug(), userB.email(), INITIAL_PASSWORD);

        byte[] pngBytes = new byte[] {
                (byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
                0x00, 0x00, 0x00, 0x0D, 'I', 'H', 'D', 'R',
                0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01
        };
        byte[] jpegBytes = new byte[] { (byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 0x00, 0x10 };
        byte[] webpBytes = new byte[] {
                'R', 'I', 'F', 'F', 0x20, 0x00, 0x00, 0x00,
                'W', 'E', 'B', 'P', 'V', 'P', '8', ' '
        };

        // 1. Choose a palette preset first, then upload custom cover (must preserve coverPreset)
        mockMvc.perform(put("/api/v1/auth/profile/cover")
                        .header("Authorization", "Bearer " + tokenA)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("coverPreset", "oceano-clinico"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.profile.coverPreset").value("oceano-clinico"));

        mockMvc.perform(multipart("/api/v1/auth/profile/avatar")
                        .file(new MockMultipartFile("file", "avatar.png", "image/png", pngBytes))
                        .with(req -> { req.setMethod("PUT"); return req; })
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.profile.hasAvatar").value(true))
                .andExpect(jsonPath("$.profile.hasCustomCover").value(false));

        mockMvc.perform(multipart("/api/v1/auth/profile/cover/image")
                        .file(new MockMultipartFile("file", "cover.webp", "image/webp", webpBytes))
                        .with(req -> { req.setMethod("PUT"); return req; })
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.profile.hasAvatar").value(true))
                .andExpect(jsonPath("$.profile.hasCustomCover").value(true))
                .andExpect(jsonPath("$.profile.coverPreset").value("oceano-clinico"));

        // 2. Reload session and fetch both images independently
        mockMvc.perform(get("/api/v1/auth/session")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.profile.hasAvatar").value(true))
                .andExpect(jsonPath("$.profile.hasCustomCover").value(true))
                .andExpect(jsonPath("$.profile.coverPreset").value("oceano-clinico"));

        mockMvc.perform(get("/api/v1/auth/profile/avatar")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", "image/png"))
                .andExpect(content().bytes(pngBytes));

        mockMvc.perform(get("/api/v1/auth/profile/cover/image")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", "image/webp"))
                .andExpect(content().bytes(webpBytes));

        // 3. User B cannot see user A's images and uploading user B's JPEG does not affect user A
        mockMvc.perform(get("/api/v1/auth/profile/avatar")
                        .header("Authorization", "Bearer " + tokenB))
                .andExpect(status().isNotFound());

        mockMvc.perform(multipart("/api/v1/auth/profile/avatar")
                        .file(new MockMultipartFile("file", "b.jpg", "image/jpeg", jpegBytes))
                        .with(req -> { req.setMethod("PUT"); return req; })
                        .header("Authorization", "Bearer " + tokenB))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.profile.hasAvatar").value(true));

        mockMvc.perform(get("/api/v1/auth/profile/avatar")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(content().bytes(pngBytes));

        // 4. Invalid upload (SVG) is rejected and preserves user A's existing avatar
        byte[] svgBytes = "<svg xmlns=\"http://www.w3.org/2000/svg\"></svg>".getBytes(StandardCharsets.UTF_8);
        mockMvc.perform(multipart("/api/v1/auth/profile/avatar")
                        .file(new MockMultipartFile("file", "evil.svg", "image/svg+xml", svgBytes))
                        .with(req -> { req.setMethod("PUT"); return req; })
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));

        mockMvc.perform(get("/api/v1/auth/profile/avatar")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(content().bytes(pngBytes));

        // 5. Remove avatar independently (cover remains), then remove cover (resets to azul-petcare)
        mockMvc.perform(delete("/api/v1/auth/profile/avatar")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.profile.hasAvatar").value(false))
                .andExpect(jsonPath("$.profile.hasCustomCover").value(true));

        mockMvc.perform(delete("/api/v1/auth/profile/cover")
                        .header("Authorization", "Bearer " + tokenA))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.profile.hasAvatar").value(false))
                .andExpect(jsonPath("$.profile.hasCustomCover").value(false))
                .andExpect(jsonPath("$.profile.coverPreset").value("azul-petcare"));

        // 6. Audit entries recorded without binary content
        List<String> auditActions = jdbcTemplate.queryForList(
                """
                SELECT action
                  FROM audit_entries
                 WHERE tenant_id = ? AND entity_id = ?
                 ORDER BY occurred_at ASC
                """,
                String.class,
                userA.tenantId(),
                userA.userId());
        assertThat(auditActions).contains(
                "OWN_AVATAR_UPDATED",
                "OWN_COVER_IMAGE_UPDATED",
                "OWN_AVATAR_REMOVED",
                "OWN_COVER_RESET");
    }

    private String loginAndGetToken(String slug, String email, String password) throws Exception {
        MvcResult result = mockMvc.perform(post(LOGIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "clinicSlug", slug,
                                "email", email,
                                "password", password))))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode body = objectMapper.readTree(result.getResponse().getContentAsString());
        return body.get("accessToken").asText();
    }

    private Fixture insertFictionalUser(String prefix, String email) {
        UUID tenantId = UUID.randomUUID();
        UUID branchId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        UUID roleId = UUID.randomUUID();
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        String slug = prefix + "-" + suffix;

        jdbcTemplate.update("""
                INSERT INTO tenants (id, name, slug, plan, status, created_at)
                VALUES (?, 'Fictional Clinic', ?, 'STARTER', 'ACTIVO', now())
                """, tenantId, slug);
        jdbcTemplate.update("""
                INSERT INTO branches (id, tenant_id, name, time_zone, active, created_at)
                VALUES (?, ?, 'Main Branch', 'America/Lima', true, now())
                """, branchId, tenantId);
        jdbcTemplate.update("""
                INSERT INTO users (
                    id, tenant_id, first_name, last_name, email,
                    password_hash, status, created_at
                ) VALUES (?, ?, 'Alex', 'Fictional', ?, ?, 'ACTIVO', now())
                """, userId, tenantId, email, passwordEncoder.encode(INITIAL_PASSWORD));
        jdbcTemplate.update("""
                INSERT INTO roles (id, tenant_id, name, system, created_at)
                VALUES (?, ?, 'VETERINARIO', true, now())
                """, roleId, tenantId);
        jdbcTemplate.update("""
                INSERT INTO user_roles (tenant_id, user_id, role_id, assigned_at)
                VALUES (?, ?, ?, now())
                """, tenantId, userId, roleId);
        jdbcTemplate.update("""
                INSERT INTO user_branches (tenant_id, user_id, branch_id, primary_branch, assigned_at)
                VALUES (?, ?, ?, true, now())
                """, tenantId, userId, branchId);
        return new Fixture(tenantId, branchId, userId, slug, email);
    }

    private Fixture insertAdditionalUserInTenant(UUID tenantId, UUID branchId, String email) {
        UUID userId = UUID.randomUUID();
        jdbcTemplate.update("""
                INSERT INTO users (
                    id, tenant_id, first_name, last_name, email,
                    password_hash, status, created_at
                ) VALUES (?, ?, 'Sam', 'Colleague', ?, ?, 'ACTIVO', now())
                """, userId, tenantId, email, passwordEncoder.encode(INITIAL_PASSWORD));
        jdbcTemplate.update("""
                INSERT INTO user_branches (tenant_id, user_id, branch_id, primary_branch, assigned_at)
                VALUES (?, ?, ?, true, now())
                """, tenantId, userId, branchId);
        return new Fixture(tenantId, branchId, userId, null, email);
    }

    private record Fixture(UUID tenantId, UUID branchId, UUID userId, String slug, String email) {
    }
}
