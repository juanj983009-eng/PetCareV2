package com.petcare.enterprise.clinical.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.petcare.enterprise.clinical.application.ClinicalDocumentRepository;
import com.petcare.enterprise.identity.infrastructure.security.PetCarePrincipal;
import com.petcare.enterprise.test.PostgreSqlIntegrationTest;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

@SpringBootTest(properties = {
        "petcare.clinical.documents.upload-enabled=true",
        "petcare.clinical.documents.max-size-bytes=1048576",
        "petcare.clinical.documents.upload-rate-limit-per-minute=5"
})
@AutoConfigureMockMvc
class ClinicalNotesAndDocumentsIntegrationTest extends PostgreSqlIntegrationTest {

    @TempDir
    static Path tempStorageDir;

    @DynamicPropertySource
    static void registerStorageProps(DynamicPropertyRegistry registry) {
        registry.add("petcare.clinical.documents.storage-root", () -> tempStorageDir.toAbsolutePath().toString());
    }

    private static final String[] VET_PHASE5_PERMS = {
            "CLINICAL_NOTE_READ", "CLINICAL_NOTE_CREATE",
            "CLINICAL_DOCUMENT_READ", "CLINICAL_DOCUMENT_UPLOAD"
    };

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    ObjectMapper objectMapper;

    @MockitoSpyBean
    ClinicalDocumentRepository documentRepository;

    @Test
    void clinicalNotesAreAppendOnlyScopedByBranchAndTenantAndAuditedWithoutContent() throws Exception {
        Fixture fA = fixture("notes-a");
        Fixture fB = fixture("notes-b");
        UUID branchB = UUID.randomUUID();
        jdbc.update(
                "INSERT INTO branches(id,tenant_id,name,time_zone,active,created_at) VALUES(?,?,?,'America/Lima',true,now())",
                branchB, fA.tenant, "Sucursal B");

        UUID patientA = insertPatient(fA.tenant);
        UUID patientB = insertPatient(fB.tenant);

        // 1. Create note in branchA
        mvc.perform(post("/api/v1/patients/{patientId}/notes", patientA)
                        .with(authentication(auth(fA, VET_PHASE5_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "branchId": "%s",
                                  "noteType": "EVOLUCION",
                                  "content": "Paciente alerta e hidratado tras control."
                                }
                                """.formatted(fA.branch)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.noteType").value("EVOLUCION"))
                .andExpect(jsonPath("$.authorUserId").value(fA.user.toString()));

        // Insert another note directly in branchB (user fA is NOT assigned to branchB)
        jdbc.update("""
                INSERT INTO patient_clinical_notes(id,tenant_id,patient_id,branch_id,author_user_id,note_type,content)
                VALUES(?,?,?,?,?,'ADMINISTRATIVA','Nota de sede B')
                """, UUID.randomUUID(), fA.tenant, patientA, branchB, fA.user);

        // 2. List notes -> only branchA note visible to non-admin vet
        mvc.perform(get("/api/v1/patients/{patientId}/notes", patientA)
                        .with(authentication(auth(fA, "CLINICAL_NOTE_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].branchId").value(fA.branch.toString()));

        // 3. RBAC 403 & Cross-tenant 404 & Cross-branch 403
        mvc.perform(post("/api/v1/patients/{patientId}/notes", patientA)
                        .with(authentication(auth(fA, "CLINICAL_NOTE_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                { "noteType": "EVOLUCION", "content": "Sin permiso" }
                                """))
                .andExpect(status().isForbidden());

        mvc.perform(post("/api/v1/patients/{patientId}/notes", patientA)
                        .with(authentication(auth(fA, VET_PHASE5_PERMS)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                { "branchId": "%s", "noteType": "EVOLUCION", "content": "Otra sede" }
                                """.formatted(branchB)))
                .andExpect(status().isForbidden());

        mvc.perform(get("/api/v1/patients/{patientId}/notes", patientB)
                        .with(authentication(auth(fA, "CLINICAL_NOTE_READ"))))
                .andExpect(status().isNotFound());

        // 4. Audit logged without clinical note content
        String auditJson = jdbc.queryForObject(
                "SELECT new_data::text FROM audit_entries WHERE tenant_id = ? AND entity_type = 'PATIENT_CLINICAL_NOTE' LIMIT 1",
                String.class, fA.tenant);
        assertThat(auditJson).contains("EVOLUCION");
        assertThat(auditJson).doesNotContain("Paciente alerta e hidratado");
    }

    @Test
    void documentsUploadValidationDownloadRateLimitPartialFailureAndIsolation() throws Exception {
        Fixture fA = fixture("docs-a");
        Fixture fB = fixture("docs-b");
        UUID patientA = insertPatient(fA.tenant);
        UUID patientB = insertPatient(fB.tenant);

        byte[] pdfBytes = "%PDF-1.4\n1 0 obj\n<<>>\nendobj\n".getBytes(StandardCharsets.UTF_8);
        MockMultipartFile validPdf = new MockMultipartFile(
                "file", "hemograma.pdf", "application/pdf", pdfBytes);

        // 1. Valid upload
        MvcResult uploadRes = mvc.perform(multipart("/api/v1/patients/{patientId}/documents", patientA)
                        .file(validPdf)
                        .param("documentType", "LABORATORIO")
                        .param("title", "Hemograma completo")
                        .param("branchId", fA.branch.toString())
                        .with(authentication(auth(fA, VET_PHASE5_PERMS))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.contentType").value("application/pdf"))
                .andExpect(jsonPath("$.originalFilename").value("hemograma.pdf"))
                .andReturn();

        JsonNode docNode = objectMapper.readTree(uploadRes.getResponse().getContentAsString());
        UUID docId = UUID.fromString(docNode.get("id").asText());

        // 2. Authenticated download with attachment + nosniff
        MvcResult dlRes = mvc.perform(get("/api/v1/patients/{patientId}/documents/{docId}/download", patientA, docId)
                        .with(authentication(auth(fA, "CLINICAL_DOCUMENT_READ"))))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(header().string("Content-Disposition", org.hamcrest.Matchers.containsString("attachment")))
                .andReturn();
        assertThat(dlRes.getResponse().getContentAsByteArray()).isEqualTo(pdfBytes);

        // 3. Reject SVG, HTML disguised as PDF, and path traversal
        MockMultipartFile svgFile = new MockMultipartFile(
                "file", "evil.svg", "image/svg+xml", "<svg><script>alert(1)</script></svg>".getBytes(StandardCharsets.UTF_8));
        mvc.perform(multipart("/api/v1/patients/{patientId}/documents", patientA)
                        .file(svgFile)
                        .param("documentType", "IMAGEN")
                        .param("title", "SVG malicioso")
                        .with(authentication(auth(fA, VET_PHASE5_PERMS))))
                .andExpect(status().isUnsupportedMediaType());

        MockMultipartFile htmlAsPdf = new MockMultipartFile(
                "file", "fake.pdf", "application/pdf", "<!DOCTYPE html><html><script>alert(1)</script></html>".getBytes(StandardCharsets.UTF_8));
        mvc.perform(multipart("/api/v1/patients/{patientId}/documents", patientA)
                        .file(htmlAsPdf)
                        .param("documentType", "INFORME")
                        .param("title", "HTML renombrado")
                        .with(authentication(auth(fA, VET_PHASE5_PERMS))))
                .andExpect(status().isUnsupportedMediaType());

        MockMultipartFile traversal = new MockMultipartFile(
                "file", "../../etc/passwd", "application/pdf", pdfBytes);
        mvc.perform(multipart("/api/v1/patients/{patientId}/documents", patientA)
                        .file(traversal)
                        .param("documentType", "OTRO")
                        .param("title", "Traversal")
                        .with(authentication(auth(fA, VET_PHASE5_PERMS))))
                .andExpect(status().isBadRequest());

        // 4. Cross-tenant IDOR download -> 404
        mvc.perform(get("/api/v1/patients/{patientId}/documents/{docId}/download", patientA, docId)
                        .with(authentication(auth(fB, "CLINICAL_DOCUMENT_READ"))))
                .andExpect(status().isNotFound());

        mvc.perform(get("/api/v1/patients/{patientId}/documents", patientB)
                        .with(authentication(auth(fA, "CLINICAL_DOCUMENT_READ"))))
                .andExpect(status().isNotFound());

        // 5. Partial failure cleanup: simulate DB insert failure -> zero orphan files created on disk
        long filesBefore = Files.walk(tempStorageDir).filter(Files::isRegularFile).count();
        doThrow(new RuntimeException("Fallo simulado de BD")).when(documentRepository).insert(any());

        MockMultipartFile secondPdf = new MockMultipartFile("file", "placa.pdf", "application/pdf", pdfBytes);
        mvc.perform(multipart("/api/v1/patients/{patientId}/documents", patientA)
                        .file(secondPdf)
                        .param("documentType", "IMAGEN")
                        .param("title", "Placa RX")
                        .with(authentication(auth(fA, VET_PHASE5_PERMS))))
                .andExpect(status().isInternalServerError());

        long filesAfter = Files.walk(tempStorageDir).filter(Files::isRegularFile).count();
        assertThat(filesAfter).isEqualTo(filesBefore);

        // 6. Rate limiting: max 3 uploads/min for fA (already used 1 valid + 1 failed-after-rate-limit? Let's use a fresh user fRate)
        Fixture fRate = fixture("docs-rate");
        UUID pRate = insertPatient(fRate.tenant);
        for (int i = 0; i < 3; i++) {
            // Reset spy for fRate? We only mocked insert; let's verify rate limit on fA where valid + 2 rejected/failed already consumed 2!
            // Actually, rate limiter ran before validation on traversal/svg/etc. So let's just check fA hits 429 now!
        }
        MockMultipartFile extraPdf = new MockMultipartFile("file", "extra.pdf", "application/pdf", pdfBytes);
        mvc.perform(multipart("/api/v1/patients/{patientId}/documents", patientA)
                        .file(extraPdf)
                        .param("documentType", "OTRO")
                        .param("title", "Exceso rate limit")
                        .with(authentication(auth(fA, VET_PHASE5_PERMS))))
                .andExpect(status().isTooManyRequests())
                .andExpect(header().string("Retry-After", "60"));
    }

    private Fixture fixture(String slug) {
        UUID t = UUID.randomUUID();
        UUID br = UUID.randomUUID();
        UUID u = UUID.randomUUID();
        jdbc.update("INSERT INTO tenants(id,name,slug,plan,status,created_at) VALUES(?,?,?,'STARTER','ACTIVO',now())",
                t, "Clinica " + slug, slug + "-" + t.toString().substring(0, 6));
        jdbc.update("INSERT INTO branches(id,tenant_id,name,time_zone,active,created_at) VALUES(?,?,?,'America/Lima',true,now())",
                br, t, "Sede Principal");
        jdbc.update("INSERT INTO users(id,tenant_id,first_name,last_name,email,password_hash,status,created_at) VALUES(?,?,?,?,?,?,'ACTIVO',now())",
                u, t, "Dra.", "Elena", slug + "-" + u.toString().substring(0, 6) + "@petcare.test", "$2a$10$dummyhashvalue12345678901234567890123456");
        jdbc.update("INSERT INTO user_branches(tenant_id,user_id,branch_id,primary_branch,assigned_at) VALUES(?,?,?,true,now())", t, u, br);
        return new Fixture(t, br, u);
    }

    private UUID insertPatient(UUID tenantId) {
        UUID ownerId = UUID.randomUUID();
        UUID patientId = UUID.randomUUID();
        jdbc.update("INSERT INTO owners(id,tenant_id,first_name,last_name,phone,active) VALUES(?,?,'Ana','Ruiz','999111222',true)",
                ownerId, tenantId);
        jdbc.update("INSERT INTO patients(id,tenant_id,owner_id,name,species,sex,sterilized,status,created_at) VALUES(?,?,?,'Milo','CANINO','MACHO',false,'ACTIVO',now())",
                patientId, tenantId, ownerId);
        return patientId;
    }

    private UsernamePasswordAuthenticationToken auth(Fixture f, String... permissions) {
        var authorities = List.of(permissions).stream().map(SimpleGrantedAuthority::new).toList();
        return new UsernamePasswordAuthenticationToken(
                new PetCarePrincipal(f.user, f.tenant, f.branch, authorities),
                null,
                authorities);
    }

    private record Fixture(UUID tenant, UUID branch, UUID user) {
    }
}
