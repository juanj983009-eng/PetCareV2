package com.petcare.enterprise.clinical.presentation;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.petcare.enterprise.identity.infrastructure.security.PetCarePrincipal;
import com.petcare.enterprise.test.PostgreSqlIntegrationTest;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest(properties = "petcare.clinical.documents.upload-enabled=false")
@AutoConfigureMockMvc
class ClinicalDocumentUploadDisabledIntegrationTest extends PostgreSqlIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Test
    void rejectsUploadWith503WhenUploadFeatureIsDisabled() throws Exception {
        var authorities = List.of(new SimpleGrantedAuthority("CLINICAL_DOCUMENT_UPLOAD"));
        var principal = new PetCarePrincipal(UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), authorities);
        var auth = new UsernamePasswordAuthenticationToken(principal, null, authorities);

        MockMultipartFile pdf = new MockMultipartFile(
                "file", "doc.pdf", "application/pdf", "%PDF-1.4\n".getBytes(StandardCharsets.UTF_8));

        mvc.perform(multipart("/api/v1/patients/{patientId}/documents", UUID.randomUUID())
                        .file(pdf)
                        .param("documentType", "OTRO")
                        .param("title", "Deshabilitado")
                        .with(authentication(auth)))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("SERVICE_UNAVAILABLE"));
    }
}
