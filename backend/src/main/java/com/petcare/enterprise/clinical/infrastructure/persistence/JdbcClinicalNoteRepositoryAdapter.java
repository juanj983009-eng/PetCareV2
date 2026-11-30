package com.petcare.enterprise.clinical.infrastructure.persistence;

import com.petcare.enterprise.clinical.application.ClinicalNoteRepository;
import com.petcare.enterprise.clinical.application.ClinicalNoteUseCase.ClinicalNoteResult;
import com.petcare.enterprise.clinical.application.ClinicalNoteUseCase.NotePageResult;
import java.sql.Timestamp;
import java.sql.Types;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
class JdbcClinicalNoteRepositoryAdapter implements ClinicalNoteRepository {

    private static final String BRANCH_ACCESS_PREDICATE = """
            (
                EXISTS (
                    SELECT 1
                    FROM user_roles ur
                    JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
                    WHERE ur.tenant_id = :tenantId
                      AND ur.user_id = :actorUserId
                      AND upper(r.name) = 'ADMINISTRADOR'
                )
                OR EXISTS (
                    SELECT 1
                    FROM user_branches ub
                    WHERE ub.tenant_id = :tenantId
                      AND ub.user_id = :actorUserId
                      AND ub.branch_id = n.branch_id
                )
            )
            """;

    private final NamedParameterJdbcTemplate jdbc;

    JdbcClinicalNoteRepositoryAdapter(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = Objects.requireNonNull(jdbc, "jdbc is required");
    }

    @Override
    public NotePageResult findByPatient(
            UUID tenantId, UUID actorUserId, UUID patientId, String noteType, int page, int size) {
        int safePage = Math.max(page, 0);
        int safeSize = Math.min(Math.max(size, 1), 100);
        var params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("actorUserId", actorUserId)
                .addValue("patientId", patientId)
                .addValue("noteType", noteType, Types.VARCHAR)
                .addValue("limit", safeSize)
                .addValue("offset", (long) safePage * safeSize);

        Long totalObj = jdbc.queryForObject("""
                SELECT COUNT(*)
                FROM patient_clinical_notes n
                WHERE n.tenant_id = :tenantId
                  AND n.patient_id = :patientId
                  AND (CAST(:noteType AS varchar) IS NULL OR n.note_type = CAST(:noteType AS varchar))
                  AND """ + BRANCH_ACCESS_PREDICATE, params, Long.class);
        long total = totalObj != null ? totalObj : 0L;
        int totalPages = total == 0 ? 0 : (int) Math.ceil((double) total / safeSize);

        List<ClinicalNoteResult> items = total == 0 ? List.of() : jdbc.query("""
                SELECT n.id, n.patient_id, n.branch_id, b.name AS branch_name,
                       n.author_user_id,
                       NULLIF(btrim(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), '') AS author_name,
                       n.note_type, n.content, n.created_at
                FROM patient_clinical_notes n
                JOIN branches b ON b.tenant_id = n.tenant_id AND b.id = n.branch_id
                LEFT JOIN users u ON u.tenant_id = n.tenant_id AND u.id = n.author_user_id
                WHERE n.tenant_id = :tenantId
                  AND n.patient_id = :patientId
                  AND (CAST(:noteType AS varchar) IS NULL OR n.note_type = CAST(:noteType AS varchar))
                  AND """ + BRANCH_ACCESS_PREDICATE + """
                ORDER BY n.created_at DESC, n.id DESC
                LIMIT :limit OFFSET :offset
                """, params, (rs, rowNum) -> new ClinicalNoteResult(
                rs.getObject("id", UUID.class),
                rs.getObject("patient_id", UUID.class),
                rs.getObject("branch_id", UUID.class),
                rs.getString("branch_name"),
                rs.getObject("author_user_id", UUID.class),
                rs.getString("author_name"),
                rs.getString("note_type"),
                rs.getString("content"),
                rs.getTimestamp("created_at").toInstant()));

        return new NotePageResult(items, safePage, safeSize, total, totalPages);
    }

    @Override
    public ClinicalNoteResult insert(NewNoteRecord r) {
        var params = new MapSqlParameterSource()
                .addValue("id", r.id())
                .addValue("tenantId", r.tenantId())
                .addValue("patientId", r.patientId())
                .addValue("branchId", r.branchId())
                .addValue("authorUserId", r.authorUserId())
                .addValue("noteType", r.noteType())
                .addValue("content", r.content())
                .addValue("createdAt", Timestamp.from(r.createdAt()));

        jdbc.update("""
                INSERT INTO patient_clinical_notes (
                    id, tenant_id, patient_id, branch_id, author_user_id, note_type, content, created_at
                ) VALUES (
                    :id, :tenantId, :patientId, :branchId, :authorUserId, :noteType, :content, :createdAt
                )
                """, params);

        return jdbc.queryForObject("""
                SELECT n.id, n.patient_id, n.branch_id, b.name AS branch_name,
                       n.author_user_id,
                       NULLIF(btrim(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), '') AS author_name,
                       n.note_type, n.content, n.created_at
                FROM patient_clinical_notes n
                JOIN branches b ON b.tenant_id = n.tenant_id AND b.id = n.branch_id
                LEFT JOIN users u ON u.tenant_id = n.tenant_id AND u.id = n.author_user_id
                WHERE n.tenant_id = :tenantId AND n.id = :id
                """, new MapSqlParameterSource().addValue("tenantId", r.tenantId()).addValue("id", r.id()),
                (rs, rowNum) -> new ClinicalNoteResult(
                        rs.getObject("id", UUID.class),
                        rs.getObject("patient_id", UUID.class),
                        rs.getObject("branch_id", UUID.class),
                        rs.getString("branch_name"),
                        rs.getObject("author_user_id", UUID.class),
                        rs.getString("author_name"),
                        rs.getString("note_type"),
                        rs.getString("content"),
                        rs.getTimestamp("created_at").toInstant()));
    }
}
