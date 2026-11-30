package com.petcare.enterprise.clinical.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

@Testcontainers
class ClinicalPhase5MigrationTest {

    @Container
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:18-alpine")
            .withDatabaseName("petcare_mig5_test")
            .withUsername("petcare_mig5")
            .withPassword("local-test-only");

    @Test
    void upgradesFromV29ToV30PreservingDataEnforcingAppendOnlyNotesAndAssigningPermissions() throws SQLException {
        try (Connection conn = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
             Statement stmt = conn.createStatement()) {
            stmt.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;");
        }

        Flyway.configure()
                .dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
                .locations("classpath:db/migration")
                .target("29")
                .load()
                .migrate();

        UUID tenantId = UUID.randomUUID();
        UUID branchId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        UUID ownerId = UUID.randomUUID();
        UUID patientId = UUID.randomUUID();
        UUID trId = UUID.randomUUID();

        try (Connection conn = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())) {
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO tenants(id,name,slug,plan,status,created_at) VALUES(?,?,?,'STARTER','ACTIVO',now())")) {
                ps.setObject(1, tenantId);
                ps.setString(2, "Clinica V29");
                ps.setString(3, "v29-clinic");
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO branches(id,tenant_id,name,time_zone,active,created_at) VALUES(?,?,?,'America/Lima',true,now())")) {
                ps.setObject(1, branchId);
                ps.setObject(2, tenantId);
                ps.setString(3, "Sede Central");
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO users(id,tenant_id,first_name,last_name,email,password_hash,status,created_at) VALUES(?,?,?,?,?,?,'ACTIVO',now())")) {
                ps.setObject(1, userId);
                ps.setObject(2, tenantId);
                ps.setString(3, "Dra.");
                ps.setString(4, "Ana");
                ps.setString(5, "vet-v29@test.local");
                ps.setString(6, "$2a$10$dummyhashvalue12345678901234567890123456");
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO owners(id,tenant_id,first_name,last_name,phone,active) VALUES(?,?,'Luis','Paz','999111222',true)")) {
                ps.setObject(1, ownerId);
                ps.setObject(2, tenantId);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO patients(id,tenant_id,owner_id,name,species,sex,sterilized,status,created_at) VALUES(?,?,?,'Bobby','CANINO','MACHO',false,'ACTIVO',now())")) {
                ps.setObject(1, patientId);
                ps.setObject(2, tenantId);
                ps.setObject(3, ownerId);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO patient_treatments(id,tenant_id,patient_id,branch_id,treatment_name,origin_type,status,recorded_by,updated_by) VALUES(?,?,?,?,'Terapia V29','DIRECTA_CLINICA','ACTIVO',?,?)")) {
                ps.setObject(1, trId);
                ps.setObject(2, tenantId);
                ps.setObject(3, patientId);
                ps.setObject(4, branchId);
                ps.setObject(5, userId);
                ps.setObject(6, userId);
                ps.executeUpdate();
            }
        }

        Flyway.configure()
                .dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
                .locations("classpath:db/migration")
                .load()
                .migrate();

        try (Connection conn = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())) {
            try (PreparedStatement ps = conn.prepareStatement("SELECT COUNT(*) FROM patient_treatments WHERE id = ?")) {
                ps.setObject(1, trId);
                try (ResultSet rs = ps.executeQuery()) {
                    assertThat(rs.next()).isTrue();
                    assertThat(rs.getInt(1)).isEqualTo(1);
                }
            }

            try (PreparedStatement ps = conn.prepareStatement(
                    "SELECT COUNT(*) FROM permissions WHERE code IN ('CLINICAL_DOCUMENT_READ','CLINICAL_DOCUMENT_UPLOAD','CLINICAL_NOTE_READ','CLINICAL_NOTE_CREATE')")) {
                try (ResultSet rs = ps.executeQuery()) {
                    assertThat(rs.next()).isTrue();
                    assertThat(rs.getInt(1)).isEqualTo(4);
                }
            }

            UUID noteId = UUID.randomUUID();
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO patient_clinical_notes(id,tenant_id,patient_id,branch_id,author_user_id,note_type,content) VALUES(?,?,?,?,?,'EVOLUCION','Nota inicial')")) {
                ps.setObject(1, noteId);
                ps.setObject(2, tenantId);
                ps.setObject(3, patientId);
                ps.setObject(4, branchId);
                ps.setObject(5, userId);
                ps.executeUpdate();
            }

            assertThatThrownBy(() -> {
                try (PreparedStatement ps = conn.prepareStatement(
                        "UPDATE patient_clinical_notes SET content = 'Alterado' WHERE id = ?")) {
                    ps.setObject(1, noteId);
                    ps.executeUpdate();
                }
            }).isInstanceOf(SQLException.class)
              .hasMessageContaining("append-only");
        }
    }
}
