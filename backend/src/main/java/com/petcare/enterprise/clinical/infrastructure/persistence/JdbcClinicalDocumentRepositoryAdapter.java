package com.petcare.enterprise.clinical.infrastructure.persistence;

import com.petcare.enterprise.clinical.application.ClinicalDocumentRepository;
import com.petcare.enterprise.clinical.application.ClinicalDocumentUseCase.ClinicalDocumentResult;
import com.petcare.enterprise.clinical.application.ClinicalDocumentUseCase.DocumentPageResult;
import java.sql.Timestamp;
import java.sql.Types;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
class JdbcClinicalDocumentRepositoryAdapter implements ClinicalDocumentRepository {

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
                      AND ub.branch_id = d.branch_id
                )
            )
            """;

    private final NamedParameterJdbcTemplate jdbc;

    JdbcClinicalDocumentRepositoryAdapter(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = Objects.requireNonNull(jdbc, "jdbc is required");
    }

    @Override
    public DocumentPageResult findByPatient(
            UUID tenantId,
            UUID actorUserId,
            UUID patientId,
            String documentType,
            int page,
            int size,
            boolean uploadEnabled,
            long maxSizeBytes) {
        int safePage = Math.max(page, 0);
        int safeSize = Math.min(Math.max(size, 1), 100);
        var params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("actorUserId", actorUserId)
                .addValue("patientId", patientId)
                .addValue("documentType", documentType, Types.VARCHAR)
                .addValue("limit", safeSize)
                .addValue("offset", (long) safePage * safeSize);

        Long totalObj = jdbc.queryForObject("""
                SELECT COUNT(*)
                FROM patient_clinical_documents d
                WHERE d.tenant_id = :tenantId
                  AND d.patient_id = :patientId
                  AND (CAST(:documentType AS varchar) IS NULL OR d.document_type = CAST(:documentType AS varchar))
                  AND """ + BRANCH_ACCESS_PREDICATE, params, Long.class);
        long total = totalObj != null ? totalObj : 0L;
        int totalPages = total == 0 ? 0 : (int) Math.ceil((double) total / safeSize);

        List<ClinicalDocumentResult> items = total == 0 ? List.of() : jdbc.query("""
                SELECT d.id, d.patient_id, d.branch_id, b.name AS branch_name,
                       d.consultation_id, d.uploaded_by,
                       NULLIF(btrim(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), '') AS uploader_name,
                       d.document_type, d.title, d.original_filename, d.content_type,
                       d.size_bytes, d.sha256_checksum, d.created_at
                FROM patient_clinical_documents d
                JOIN branches b ON b.tenant_id = d.tenant_id AND b.id = d.branch_id
                LEFT JOIN users u ON u.tenant_id = d.tenant_id AND u.id = d.uploaded_by
                WHERE d.tenant_id = :tenantId
                  AND d.patient_id = :patientId
                  AND (CAST(:documentType AS varchar) IS NULL OR d.document_type = CAST(:documentType AS varchar))
                  AND """ + BRANCH_ACCESS_PREDICATE + """
                ORDER BY d.created_at DESC, d.id DESC
                LIMIT :limit OFFSET :offset
                """, params, (rs, rowNum) -> new ClinicalDocumentResult(
                rs.getObject("id", UUID.class),
                rs.getObject("patient_id", UUID.class),
                rs.getObject("branch_id", UUID.class),
                rs.getString("branch_name"),
                rs.getObject("consultation_id", UUID.class),
                rs.getObject("uploaded_by", UUID.class),
                rs.getString("uploader_name"),
                rs.getString("document_type"),
                rs.getString("title"),
                rs.getString("original_filename"),
                rs.getString("content_type"),
                rs.getLong("size_bytes"),
                rs.getString("sha256_checksum"),
                rs.getTimestamp("created_at").toInstant()));

        return new DocumentPageResult(items, safePage, safeSize, total, totalPages, uploadEnabled, maxSizeBytes);
    }

    @Override
    public Optional<StoredDocumentRecord> findById(UUID tenantId, UUID patientId, UUID documentId) {
        var params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("patientId", patientId)
                .addValue("documentId", documentId);
        List<StoredDocumentRecord> rows = jdbc.query("""
                SELECT id, tenant_id, patient_id, branch_id, original_filename, content_type,
                       size_bytes, storage_key, sha256_checksum
                FROM patient_clinical_documents
                WHERE tenant_id = :tenantId AND patient_id = :patientId AND id = :documentId
                """, params, (rs, rowNum) -> new StoredDocumentRecord(
                rs.getObject("id", UUID.class),
                rs.getObject("tenant_id", UUID.class),
                rs.getObject("patient_id", UUID.class),
                rs.getObject("branch_id", UUID.class),
                rs.getString("original_filename"),
                rs.getString("content_type"),
                rs.getLong("size_bytes"),
                rs.getString("storage_key"),
                rs.getString("sha256_checksum")));
        return rows.stream().findFirst();
    }

    @Override
    public ClinicalDocumentResult insert(NewDocumentRecord r) {
        var params = new MapSqlParameterSource()
                .addValue("id", r.id())
                .addValue("tenantId", r.tenantId())
                .addValue("patientId", r.patientId())
                .addValue("branchId", r.branchId())
                .addValue("consultationId", r.consultationId(), Types.OTHER)
                .addValue("uploadedBy", r.uploadedBy())
                .addValue("documentType", r.documentType())
                .addValue("title", r.title())
                .addValue("originalFilename", r.originalFilename())
                .addValue("contentType", r.contentType())
                .addValue("sizeBytes", r.sizeBytes())
                .addValue("storageKey", r.storageKey())
                .addValue("sha256Checksum", r.sha256Checksum())
                .addValue("createdAt", Timestamp.from(r.createdAt()));

        jdbc.update("""
                INSERT INTO patient_clinical_documents (
                    id, tenant_id, patient_id, branch_id, consultation_id, uploaded_by,
                    document_type, title, original_filename, content_type, size_bytes,
                    storage_key, sha256_checksum, created_at
                ) VALUES (
                    :id, :tenantId, :patientId, :branchId, :consultationId, :uploadedBy,
                    :documentType, :title, :originalFilename, :contentType, :sizeBytes,
                    :storageKey, :sha256Checksum, :createdAt
                )
                """, params);

        return jdbc.queryForObject("""
                SELECT d.id, d.patient_id, d.branch_id, b.name AS branch_name,
                       d.consultation_id, d.uploaded_by,
                       NULLIF(btrim(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))), '') AS uploader_name,
                       d.document_type, d.title, d.original_filename, d.content_type,
                       d.size_bytes, d.sha256_checksum, d.created_at
                FROM patient_clinical_documents d
                JOIN branches b ON b.tenant_id = d.tenant_id AND b.id = d.branch_id
                LEFT JOIN users u ON u.tenant_id = d.tenant_id AND u.id = d.uploaded_by
                WHERE d.tenant_id = :tenantId AND d.id = :id
                """, new MapSqlParameterSource().addValue("tenantId", r.tenantId()).addValue("id", r.id()),
                (rs, rowNum) -> new ClinicalDocumentResult(
                        rs.getObject("id", UUID.class),
                        rs.getObject("patient_id", UUID.class),
                        rs.getObject("branch_id", UUID.class),
                        rs.getString("branch_name"),
                        rs.getObject("consultation_id", UUID.class),
                        rs.getObject("uploaded_by", UUID.class),
                        rs.getString("uploader_name"),
                        rs.getString("document_type"),
                        rs.getString("title"),
                        rs.getString("original_filename"),
                        rs.getString("content_type"),
                        rs.getLong("size_bytes"),
                        rs.getString("sha256_checksum"),
                        rs.getTimestamp("created_at").toInstant()));
    }
}
