package com.petcare.enterprise.clinical.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.petcare.enterprise.identity.infrastructure.security.PetCarePrincipal;
import com.petcare.enterprise.test.PostgreSqlIntegrationTest;
import java.util.List;
import java.util.UUID;
import org.hamcrest.Matchers;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest
@AutoConfigureMockMvc
class PatientAllergyControllerIntegrationTest extends PostgreSqlIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    ObjectMapper objectMapper;

    @Test
    void registersListsUpdatesAndTransitionsStatusPreservingLegacyAllergies() throws Exception {
        Fixture f = fixture("allergy-flow");
        UUID patientId = insertPatientWithLegacyAllergy(f.tenant, "Penicilina historica texto libre");

        MvcResult createdResult = mvc.perform(post("/api/v1/patients/{patientId}/allergies", patientId)
                        .with(authentication(auth(f, "PATIENT_READ", "CONSULTATION_UPDATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "allergyType": "medicamento",
                                  "allergen": "Amoxicilina",
                                  "reaction": "Urticaria facial",
                                  "severity": "severa",
                                  "notes": "Confirmada en consulta"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(header().string("Location", Matchers.containsString("/api/v1/patients/" + patientId + "/allergies/")))
                .andExpect(jsonPath("$.allergyType").value("MEDICAMENTO"))
                .andExpect(jsonPath("$.allergen").value("Amoxicilina"))
                .andExpect(jsonPath("$.severity").value("SEVERA"))
                .andExpect(jsonPath("$.status").value("ACTIVA"))
                .andExpect(jsonPath("$.recordedBy").value(f.user.toString()))
                .andExpect(jsonPath("$.recordedByFullName").value("Dra. Valeria Ruiz"))
                .andReturn();

        JsonNode createdJson = objectMapper.readTree(createdResult.getResponse().getContentAsString());
        UUID allergyId = UUID.fromString(createdJson.get("id").asText());

        // Legacy text in medical_records.allergies must remain untouched
        String legacyAllergies = jdbc.queryForObject(
                "SELECT allergies FROM medical_records WHERE tenant_id = ? AND patient_id = ?",
                String.class, f.tenant, patientId);
        assertThat(legacyAllergies).isEqualTo("Penicilina historica texto libre");

        // Register a second allergy with DESCONOCIDA severity
        mvc.perform(post("/api/v1/patients/{patientId}/allergies", patientId)
                        .with(authentication(auth(f, "CONSULTATION_UPDATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "allergyType": "DESCONOCIDO",
                                  "allergen": "Polen estacional",
                                  "severity": "DESCONOCIDA"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.severity").value("DESCONOCIDA"));

        // List all allergies
        mvc.perform(get("/api/v1/patients/{patientId}/allergies", patientId)
                        .with(authentication(auth(f, "PATIENT_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2));

        // Update first allergy
        mvc.perform(put("/api/v1/patients/{patientId}/allergies/{allergyId}", patientId, allergyId)
                        .with(authentication(auth(f, "CONSULTATION_UPDATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "allergyType": "MEDICAMENTO",
                                  "allergen": "Amoxicilina + Clavulanato",
                                  "reaction": "Edema labial",
                                  "severity": "SEVERA",
                                  "notes": "Actualizada"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.allergen").value("Amoxicilina + Clavulanato"));

        // Transition status ACTIVA -> RESUELTA
        mvc.perform(patch("/api/v1/patients/{patientId}/allergies/{allergyId}/status", patientId, allergyId)
                        .with(authentication(auth(f, "CONSULTATION_UPDATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "status": "RESUELTA",
                                  "notes": "Controlada bajo protocolo"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("RESUELTA"));

        // Invalid same-status transition RESUELTA -> RESUELTA must return 400
        mvc.perform(patch("/api/v1/patients/{patientId}/allergies/{allergyId}/status", patientId, allergyId)
                        .with(authentication(auth(f, "CONSULTATION_UPDATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"RESUELTA\"}"))
                .andExpect(status().isBadRequest());

        // Filter active only returns 1
        mvc.perform(get("/api/v1/patients/{patientId}/allergies?status=ACTIVA", patientId)
                        .with(authentication(auth(f, "PATIENT_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1));

        Integer auditCount = jdbc.queryForObject(
                "SELECT count(*) FROM audit_entries WHERE tenant_id = ? AND entity_type = 'PATIENT_ALLERGY'",
                Integer.class, f.tenant);
        assertThat(auditCount).isEqualTo(4);
    }

    @Test
    void enforcesRbacValidationAndTenantIsolation() throws Exception {
        Fixture tenantA = fixture("allergy-iso-a");
        Fixture tenantB = fixture("allergy-iso-b");
        UUID patientA = insertPatientWithLegacyAllergy(tenantA.tenant, null);
        UUID patientB = insertPatientWithLegacyAllergy(tenantB.tenant, null);

        // Unauthenticated -> 401
        mvc.perform(get("/api/v1/patients/{patientId}/allergies", patientA))
                .andExpect(status().isUnauthorized());

        // Role without PATIENT_READ / CONSULTATION_READ (e.g. ALMACEN) -> 403
        mvc.perform(get("/api/v1/patients/{patientId}/allergies", patientA)
                        .with(authentication(auth(tenantA, "INVENTORY_READ"))))
                .andExpect(status().isForbidden());

        // Role with PATIENT_READ only (e.g. RECEPCIONISTA) cannot write -> 403
        mvc.perform(post("/api/v1/patients/{patientId}/allergies", patientA)
                        .with(authentication(auth(tenantA, "PATIENT_READ", "PATIENT_UPDATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"allergyType\":\"ALIMENTO\",\"allergen\":\"Pollo\",\"severity\":\"LEVE\"}"))
                .andExpect(status().isForbidden());

        // Cross-tenant patient -> 404 (IDOR prevention)
        mvc.perform(get("/api/v1/patients/{patientId}/allergies", patientB)
                        .with(authentication(auth(tenantA, "PATIENT_READ"))))
                .andExpect(status().isNotFound());

        mvc.perform(post("/api/v1/patients/{patientId}/allergies", patientB)
                        .with(authentication(auth(tenantA, "CONSULTATION_UPDATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"allergyType\":\"ALIMENTO\",\"allergen\":\"Pollo\",\"severity\":\"LEVE\"}"))
                .andExpect(status().isNotFound());

        // Unknown property (tenantId spoofing attempt) -> 400
        mvc.perform(post("/api/v1/patients/{patientId}/allergies", patientA)
                        .with(authentication(auth(tenantA, "CONSULTATION_UPDATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"tenantId\":\"" + tenantB.tenant + "\",\"allergyType\":\"ALIMENTO\",\"allergen\":\"Pollo\",\"severity\":\"LEVE\"}"))
                .andExpect(status().isBadRequest());

        // Validation error -> 400
        mvc.perform(post("/api/v1/patients/{patientId}/allergies", patientA)
                        .with(authentication(auth(tenantA, "CONSULTATION_UPDATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"allergyType\":\"ALIMENTO\",\"allergen\":\"   \",\"severity\":\"LEVE\"}"))
                .andExpect(status().isBadRequest());
    }

    private Fixture fixture(String slug) {
        UUID t = UUID.randomUUID();
        UUID br = UUID.randomUUID();
        UUID u = UUID.randomUUID();
        jdbc.update("INSERT INTO tenants(id,name,slug,plan,status,created_at) VALUES(?,?,?,'STARTER','ACTIVO',now())",
                t, "Clinica " + slug, slug + "-" + UUID.randomUUID().toString().substring(0, 6));
        jdbc.update("INSERT INTO branches(id,tenant_id,name,time_zone,active,created_at) VALUES(?,?,?,'America/Lima',true,now())",
                br, t, "Sede Principal");
        jdbc.update("""
                INSERT INTO users(id,tenant_id,first_name,last_name,email,password_hash,status,created_at)
                VALUES(?,?,?,?,?,?,'ACTIVO',now())
                """, u, t, "Dra. Valeria", "Ruiz", slug + "-" + u.toString().substring(0, 6) + "@petcare.test", "$2a$10$dummyhashvalue12345678901234567890123456");
        return new Fixture(t, br, u);
    }

    private UUID insertPatientWithLegacyAllergy(UUID tenantId, String legacyAllergies) {
        UUID ownerId = UUID.randomUUID();
        UUID patientId = UUID.randomUUID();
        jdbc.update("INSERT INTO owners(id,tenant_id,first_name,last_name,phone,active) VALUES(?,?,'Ana','Torres','999111222',true)",
                ownerId, tenantId);
        jdbc.update("""
                INSERT INTO patients(id, tenant_id, owner_id, name, species, sex, status)
                VALUES (?, ?, ?, 'Kira', 'CANINO', 'HEMBRA', 'ACTIVO')
                """, patientId, tenantId, ownerId);
        jdbc.update("""
                INSERT INTO medical_records(id, tenant_id, patient_id, allergies)
                VALUES (?, ?, ?, ?)
                """, UUID.randomUUID(), tenantId, patientId, legacyAllergies);
        return patientId;
    }

    private UsernamePasswordAuthenticationToken auth(Fixture f, String... permissions) {
        var authorities = List.of(permissions).stream().map(SimpleGrantedAuthority::new).toList();
        return UsernamePasswordAuthenticationToken.authenticated(
                new PetCarePrincipal(f.user, f.tenant, f.branch, authorities),
                null,
                authorities);
    }

    private record Fixture(UUID tenant, UUID branch, UUID user) {}
}
