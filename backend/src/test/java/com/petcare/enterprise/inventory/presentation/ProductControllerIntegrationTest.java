package com.petcare.enterprise.inventory.presentation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.petcare.enterprise.identity.infrastructure.security.PetCarePrincipal;
import com.petcare.enterprise.inventory.domain.ProductType;
import com.petcare.enterprise.test.PostgreSqlIntegrationTest;
import java.util.List;
import java.util.Map;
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

@SpringBootTest
@AutoConfigureMockMvc
class ProductControllerIntegrationTest extends PostgreSqlIntegrationTest {

    @Autowired private MockMvc mvc;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private ObjectMapper objectMapper;

    @Test
    void registersAndEditsProductWithAuditAndRbac() throws Exception {
        Fixture clinic = fixture("clinic-prod");

        // 1. Alta con PRODUCT_CREATE
        CreateProductRequest createRequest = new CreateProductRequest(
                "SKU-AMOX-01",
                "Amoxicilina 500mg",
                "Antibióticos",
                ProductType.MEDICAMENTO,
                "Frasco",
                true,
                true,
                true);

        String responseContent = mvc.perform(post("/api/v1/products")
                        .with(authentication(auth(clinic, "PRODUCT_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(createRequest)))
                .andExpect(status().isCreated())
                .andExpect(header().string("Location", Matchers.containsString("/api/v1/products/")))
                .andExpect(jsonPath("$.sku").value("SKU-AMOX-01"))
                .andExpect(jsonPath("$.name").value("Amoxicilina 500mg"))
                .andExpect(jsonPath("$.requiresBatch").value(true))
                .andExpect(jsonPath("$.requiresPrescription").value(true))
                .andExpect(jsonPath("$.active").value(true))
                .andReturn().getResponse().getContentAsString();

        ProductResponse created = objectMapper.readValue(responseContent, ProductResponse.class);
        UUID productId = created.id();

        // Verificar auditoría de creación
        Integer createAudits = jdbc.queryForObject(
                "SELECT count(*) FROM audit_entries WHERE tenant_id = ? AND entity_id = ? AND action = 'PRODUCT_CREATED'",
                Integer.class, clinic.tenantId(), productId);
        assertThat(createAudits).isOne();

        // 2. Consulta de catálogo con PRODUCT_READ
        mvc.perform(get("/api/v1/products")
                        .with(authentication(auth(clinic, "PRODUCT_READ")))
                        .param("query", "AMOX"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content[0].id").value(productId.toString()))
                .andExpect(jsonPath("$.totalElements").value(1));

        mvc.perform(get("/api/v1/products/" + productId)
                        .with(authentication(auth(clinic, "PRODUCT_READ"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sku").value("SKU-AMOX-01"));

        // 3. Edición con PRODUCT_UPDATE
        UpdateProductRequest updateRequest = new UpdateProductRequest(
                "SKU-AMOX-01-MOD",
                "Amoxicilina Suspensión 250mg",
                "Antibióticos Orales",
                ProductType.MEDICAMENTO,
                "Frasco 100ml",
                false,
                true,
                true);

        mvc.perform(put("/api/v1/products/" + productId)
                        .with(authentication(auth(clinic, "PRODUCT_UPDATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(updateRequest)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sku").value("SKU-AMOX-01-MOD"))
                .andExpect(jsonPath("$.name").value("Amoxicilina Suspensión 250mg"))
                .andExpect(jsonPath("$.requiresBatch").value(false));

        // Verificar auditoría de actualización
        Integer updateAudits = jdbc.queryForObject(
                "SELECT count(*) FROM audit_entries WHERE tenant_id = ? AND entity_id = ? AND action = 'PRODUCT_UPDATED'",
                Integer.class, clinic.tenantId(), productId);
        assertThat(updateAudits).isOne();
    }

    @Test
    void rejectsDuplicateSkuInSameClinicAndAllowsReuseInAnotherClinic() throws Exception {
        Fixture clinicA = fixture("clinic-sku-a");
        Fixture clinicB = fixture("clinic-sku-b");

        CreateProductRequest reqA = new CreateProductRequest(
                "SKU-SHARED-99", "Insumo Quirúrgico", "Material", ProductType.INSUMO, "Caja", false, false, true);

        // Registrar en Clínica A
        mvc.perform(post("/api/v1/products")
                        .with(authentication(auth(clinicA, "PRODUCT_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(reqA)))
                .andExpect(status().isCreated());

        // Intentar registrar el mismo SKU en Clínica A -> 409 Conflict
        mvc.perform(post("/api/v1/products")
                        .with(authentication(auth(clinicA, "PRODUCT_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(reqA)))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("CONFLICT"));

        // Registrar el mismo SKU en Clínica B -> Debe permitirse (reutilización en otra clínica)
        CreateProductRequest reqB = new CreateProductRequest(
                "SKU-SHARED-99", "Otro Producto Distinto", "Varios", ProductType.PRODUCTO, "Unidad", false, false, true);

        mvc.perform(post("/api/v1/products")
                        .with(authentication(auth(clinicB, "PRODUCT_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(reqB)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.sku").value("SKU-SHARED-99"));
    }

    @Test
    void enforcesClinicIsolationBetweenTenants() throws Exception {
        Fixture clinicA = fixture("clinic-iso-a");
        Fixture clinicB = fixture("clinic-iso-b");

        CreateProductRequest reqA = new CreateProductRequest(
                "SKU-ISO-A", "Producto Privado A", "Seguridad", ProductType.PRODUCTO, "Unidad", false, false, true);

        String res = mvc.perform(post("/api/v1/products")
                        .with(authentication(auth(clinicA, "PRODUCT_CREATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(reqA)))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();

        ProductResponse prodA = objectMapper.readValue(res, ProductResponse.class);

        // Clínica B no puede consultar el producto de Clínica A por ID -> 404
        mvc.perform(get("/api/v1/products/" + prodA.id())
                        .with(authentication(auth(clinicB, "PRODUCT_READ"))))
                .andExpect(status().isNotFound());

        // Clínica B no puede ver el producto de Clínica A en el catálogo
        mvc.perform(get("/api/v1/products")
                        .with(authentication(auth(clinicB, "PRODUCT_READ")))
                        .param("query", "SKU-ISO-A"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalElements").value(0))
                .andExpect(jsonPath("$.content").isEmpty());

        // Clínica B no puede modificar el producto de Clínica A -> 404
        UpdateProductRequest reqUpdate = new UpdateProductRequest(
                "SKU-HACK", "Hack", "Seguridad", ProductType.PRODUCTO, "Unidad", false, false, true);

        mvc.perform(put("/api/v1/products/" + prodA.id())
                        .with(authentication(auth(clinicB, "PRODUCT_UPDATE")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(reqUpdate)))
                .andExpect(status().isNotFound());
    }

    @Test
    void rejectsOperationsWithoutAuthenticationOrProperPermissions() throws Exception {
        Fixture clinic = fixture("clinic-perm");

        CreateProductRequest createReq = new CreateProductRequest(
                "SKU-PERM", "Producto", "General", ProductType.PRODUCTO, "Unidad", false, false, true);

        // Sin autenticación -> 401 Unauthorized
        mvc.perform(post("/api/v1/products")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(createReq)))
                .andExpect(status().isUnauthorized());

        mvc.perform(get("/api/v1/products"))
                .andExpect(status().isUnauthorized());

        // Con autenticación pero sin permiso PRODUCT_CREATE -> 403 Forbidden
        mvc.perform(post("/api/v1/products")
                        .with(authentication(auth(clinic, "PRODUCT_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(createReq)))
                .andExpect(status().isForbidden());

        // Con autenticación pero sin permiso PRODUCT_READ -> 403 Forbidden
        mvc.perform(get("/api/v1/products")
                        .with(authentication(auth(clinic, "PRODUCT_CREATE"))))
                .andExpect(status().isForbidden());

        // Con autenticación pero sin permiso PRODUCT_UPDATE -> 403 Forbidden
        mvc.perform(put("/api/v1/products/" + UUID.randomUUID())
                        .with(authentication(auth(clinic, "PRODUCT_READ")))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(new UpdateProductRequest("S", "N", "C", ProductType.PRODUCTO, "U", false, false, true))))
                .andExpect(status().isForbidden());
    }

    private Fixture fixture(String prefix) {
        UUID tenant = UUID.randomUUID();
        UUID branch = UUID.randomUUID();
        UUID user = UUID.randomUUID();
        String slug = prefix + "-" + tenant.toString().substring(0, 8);

        jdbc.update("INSERT INTO tenants (id, name, slug, plan, status, created_at) VALUES (?, ?, ?, 'STARTER', 'ACTIVO', now())",
                tenant, "Clínica " + prefix, slug);
        jdbc.update("INSERT INTO branches (id, tenant_id, name, time_zone, active, created_at) VALUES (?, ?, 'Sede Central', 'America/Lima', true, now())",
                branch, tenant);
        jdbc.queryForObject("SELECT ensure_tenant_system_roles(?)", Object.class, tenant);
        UUID adminRole = jdbc.queryForObject("SELECT id FROM roles WHERE tenant_id = ? AND name = 'ADMINISTRADOR'", UUID.class, tenant);

        jdbc.update("INSERT INTO users (id, tenant_id, first_name, last_name, email, password_hash, status, created_at, updated_at, version) VALUES (?, ?, 'User', 'Test', ?, 'hash', 'ACTIVO', now(), now(), 0)",
                user, tenant, "user-" + user + "@petcare.test");
        jdbc.update("INSERT INTO user_branches (tenant_id, user_id, branch_id, primary_branch, assigned_at) VALUES (?, ?, ?, true, now())",
                tenant, user, branch);
        jdbc.update("INSERT INTO user_roles (tenant_id, user_id, role_id, assigned_at) VALUES (?, ?, ?, now())",
                tenant, user, adminRole);

        return new Fixture(tenant, branch, user);
    }

    private UsernamePasswordAuthenticationToken auth(Fixture f, String... permissions) {
        var authorities = java.util.Arrays.stream(permissions).map(SimpleGrantedAuthority::new).toList();
        var principal = new PetCarePrincipal(f.userId(), f.tenantId(), f.branchId(), authorities);
        return UsernamePasswordAuthenticationToken.authenticated(principal, null, authorities);
    }

    private record Fixture(UUID tenantId, UUID branchId, UUID userId) {}
}
