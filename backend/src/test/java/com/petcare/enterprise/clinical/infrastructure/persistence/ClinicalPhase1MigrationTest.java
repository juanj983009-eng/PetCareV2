package com.petcare.enterprise.clinical.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

@Testcontainers
class ClinicalPhase1MigrationTest {

    @Container
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:18-alpine")
            .withDatabaseName("petcare_mig_test")
            .withUsername("petcare_mig")
            .withPassword("local-test-only");

    @Test
    void upgradesFromV23ToV25PreservingClinicalDataAndEnforcingTenantConstraints() throws SQLException {
        try (Connection conn = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
             Statement stmt = conn.createStatement()) {
            stmt.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;");
        }

        // 1. Migrate only up to V23
        Flyway flywayV23 = Flyway.configure()
                .dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
                .locations("classpath:db/migration")
                .target("23")
                .load();
        flywayV23.migrate();

        UUID tenantA = UUID.randomUUID();
        UUID tenantB = UUID.randomUUID();
        UUID branchA = UUID.randomUUID();
        UUID userA = UUID.randomUUID();
        UUID ownerA = UUID.randomUUID();
        UUID patientA = UUID.randomUUID();
        UUID recordA = UUID.randomUUID();
        UUID appointmentA = UUID.randomUUID();
        UUID consultationA = UUID.randomUUID();
        UUID diagnosisA = UUID.randomUUID();

        // 2. Seed representative pre-V24 clinical data
        try (Connection conn = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())) {
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO tenants(id,name,slug,plan,status,created_at) VALUES(?,?,?,'STARTER','ACTIVO',now())")) {
                ps.setObject(1, tenantA);
                ps.setString(2, "Clinica A");
                ps.setString(3, "clinica-a");
                ps.executeUpdate();
                ps.setObject(1, tenantB);
                ps.setString(2, "Clinica B");
                ps.setString(3, "clinica-b");
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO branches(id,tenant_id,name,time_zone,active,created_at) VALUES(?,?,?,'America/Lima',true,now())")) {
                ps.setObject(1, branchA);
                ps.setObject(2, tenantA);
                ps.setString(3, "Sede A");
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO users(id,tenant_id,first_name,last_name,email,password_hash,status,created_at) VALUES(?,?,?,?,?,?,'ACTIVO',now())")) {
                ps.setObject(1, userA);
                ps.setObject(2, tenantA);
                ps.setString(3, "Vet");
                ps.setString(4, "Uno");
                ps.setString(5, "vet1@clinica-a.test");
                ps.setString(6, "$2a$10$dummyhashvalue12345678901234567890123456");
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO owners(id,tenant_id,first_name,last_name,phone,active) VALUES(?,?,'Ana','Lopez','999888777',true)")) {
                ps.setObject(1, ownerA);
                ps.setObject(2, tenantA);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO patients(id,tenant_id,owner_id,name,species,sex,status) VALUES(?,?,?,'Milo','FELINO','MACHO','ACTIVO')")) {
                ps.setObject(1, patientA);
                ps.setObject(2, tenantA);
                ps.setObject(3, ownerA);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO medical_records(id,tenant_id,patient_id,allergies,history) VALUES(?,?,?,'Sulfas texto legado','Antecedente previo')")) {
                ps.setObject(1, recordA);
                ps.setObject(2, tenantA);
                ps.setObject(3, patientA);
                ps.executeUpdate();
            }
            Instant t0 = Instant.parse("2026-11-20T10:00:00Z");
            Instant t1 = Instant.parse("2026-11-20T10:30:00Z");
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO appointments(id,tenant_id,patient_id,branch_id,veterinarian_id,appointment_type,starts_at,ends_at,status,created_by) VALUES(?,?,?,?,?,'CONSULTA_GENERAL',?,?,'FINALIZADA',?)")) {
                ps.setObject(1, appointmentA);
                ps.setObject(2, tenantA);
                ps.setObject(3, patientA);
                ps.setObject(4, branchA);
                ps.setObject(5, userA);
                ps.setTimestamp(6, Timestamp.from(t0));
                ps.setTimestamp(7, Timestamp.from(t1));
                ps.setObject(8, userA);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO consultations(id,tenant_id,appointment_id,patient_id,medical_record_id,branch_id,veterinarian_id,started_at,reason,status,created_by,finalized_at) VALUES(?,?,?,?,?,?,?,?,?,'FINALIZADA',?,?)")) {
                ps.setObject(1, consultationA);
                ps.setObject(2, tenantA);
                ps.setObject(3, appointmentA);
                ps.setObject(4, patientA);
                ps.setObject(5, recordA);
                ps.setObject(6, branchA);
                ps.setObject(7, userA);
                ps.setTimestamp(8, Timestamp.from(t0));
                ps.setString(9, "Motivo previo V23");
                ps.setObject(10, userA);
                ps.setTimestamp(11, Timestamp.from(t1));
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO diagnoses(id,tenant_id,consultation_id,description,diagnosis_type) VALUES(?,?,?,?,'DEFINITIVO')")) {
                ps.setObject(1, diagnosisA);
                ps.setObject(2, tenantA);
                ps.setObject(3, consultationA);
                ps.setString(4, "Otitis externa");
                ps.executeUpdate();
            }
        }

        // 3. Apply incremental migrations V24 and V25
        Flyway flywayLatest = Flyway.configure()
                .dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
                .locations("classpath:db/migration")
                .load();
        flywayLatest.migrate();

        // 4. Verify preservation, RBAC permission, and cross-tenant FK protection
        try (Connection conn = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())) {
            try (PreparedStatement ps = conn.prepareStatement("SELECT allergies FROM medical_records WHERE id = ?")) {
                ps.setObject(1, recordA);
                try (ResultSet rs = ps.executeQuery()) {
                    assertThat(rs.next()).isTrue();
                    assertThat(rs.getString(1)).isEqualTo("Sulfas texto legado");
                }
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "SELECT count(*) FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id WHERE r.tenant_id = ? AND upper(r.name) = 'VETERINARIO' AND p.code = 'CLINICAL_ADDENDUM_CREATE'")) {
                ps.setObject(1, tenantA);
                try (ResultSet rs = ps.executeQuery()) {
                    assertThat(rs.next()).isTrue();
                    assertThat(rs.getInt(1)).isEqualTo(1);
                }
            }
            // Cross-tenant FK must fail at DB level
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO patient_allergies(id,tenant_id,patient_id,allergy_type,allergen,severity,status,recorded_by,updated_by) VALUES(?,?,?,'ALIMENTO','Pollo','LEVE','ACTIVA',?,?)")) {
                ps.setObject(1, UUID.randomUUID());
                ps.setObject(2, tenantB);
                ps.setObject(3, patientA);
                ps.setObject(4, userA);
                ps.setObject(5, userA);
                assertThatThrownBy(ps::executeUpdate).isInstanceOf(SQLException.class);
            }
        }
    }
}
