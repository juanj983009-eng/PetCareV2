-- V30: Documentos clínicos privados y notas clínicas append-only (Fase 5)

CREATE TABLE patient_clinical_notes (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants (id),
    patient_id UUID NOT NULL,
    branch_id UUID NOT NULL,
    author_user_id UUID NOT NULL,
    note_type VARCHAR(30) NOT NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_patient_clinical_notes_tenant_id_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_patient_clinical_notes_patient_tenant
        FOREIGN KEY (tenant_id, patient_id) REFERENCES patients (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_clinical_notes_branch_tenant
        FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_clinical_notes_author_tenant
        FOREIGN KEY (tenant_id, author_user_id) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_patient_clinical_notes_type CHECK (
        note_type IN ('EVOLUCION', 'POSTOPERATORIO', 'ADMINISTRATIVA')
    ),
    CONSTRAINT ck_patient_clinical_notes_content_not_blank CHECK (
        btrim(content) <> '' AND length(content) <= 4000
    )
);

CREATE INDEX idx_patient_clinical_notes_tenant_patient_created
    ON patient_clinical_notes (tenant_id, patient_id, created_at DESC, id);

CREATE OR REPLACE FUNCTION prevent_patient_clinical_notes_mutation()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Las notas clinicas del paciente son inmutables (append-only).';
END;
$$;

CREATE TRIGGER trg_patient_clinical_notes_append_only
    BEFORE UPDATE OR DELETE OR TRUNCATE ON patient_clinical_notes
    FOR EACH STATEMENT
    EXECUTE FUNCTION prevent_patient_clinical_notes_mutation();

CREATE TABLE patient_clinical_documents (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants (id),
    patient_id UUID NOT NULL,
    branch_id UUID NOT NULL,
    consultation_id UUID,
    uploaded_by UUID NOT NULL,
    document_type VARCHAR(30) NOT NULL,
    title VARCHAR(180) NOT NULL,
    original_filename VARCHAR(255) NOT NULL,
    content_type VARCHAR(100) NOT NULL,
    size_bytes BIGINT NOT NULL,
    storage_key VARCHAR(500) NOT NULL,
    sha256_checksum VARCHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_patient_clinical_docs_tenant_id_id UNIQUE (tenant_id, id),
    CONSTRAINT uk_patient_clinical_docs_tenant_storage UNIQUE (tenant_id, storage_key),
    CONSTRAINT fk_patient_clinical_docs_patient_tenant
        FOREIGN KEY (tenant_id, patient_id) REFERENCES patients (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_clinical_docs_branch_tenant
        FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_clinical_docs_consultation_tenant
        FOREIGN KEY (tenant_id, consultation_id) REFERENCES consultations (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_clinical_docs_uploader_tenant
        FOREIGN KEY (tenant_id, uploaded_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_patient_clinical_docs_type CHECK (
        document_type IN ('LABORATORIO', 'IMAGEN', 'CERTIFICADO', 'INFORME', 'CONSENTIMIENTO', 'OTRO')
    ),
    CONSTRAINT ck_patient_clinical_docs_title_not_blank CHECK (
        btrim(title) <> '' AND length(btrim(title)) <= 180
    ),
    CONSTRAINT ck_patient_clinical_docs_content_type CHECK (
        content_type IN ('application/pdf', 'image/png', 'image/jpeg', 'image/webp')
    ),
    CONSTRAINT ck_patient_clinical_docs_size_positive CHECK (size_bytes > 0),
    CONSTRAINT ck_patient_clinical_docs_sha256_len CHECK (length(sha256_checksum) = 64)
);

CREATE INDEX idx_patient_clinical_docs_tenant_patient_created
    ON patient_clinical_documents (tenant_id, patient_id, created_at DESC, id);

INSERT INTO permissions (id, code, description, module, created_at) VALUES
    ('00000000-0000-4000-8000-000000000745', 'CLINICAL_DOCUMENT_READ', 'Consultar y descargar documentos clínicos privados del paciente', 'CLINICAL', now()),
    ('00000000-0000-4000-8000-000000000746', 'CLINICAL_DOCUMENT_UPLOAD', 'Cargar documentos clínicos privados del paciente', 'CLINICAL', now()),
    ('00000000-0000-4000-8000-000000000747', 'CLINICAL_NOTE_READ', 'Consultar notas clínicas append-only del paciente', 'CLINICAL', now()),
    ('00000000-0000-4000-8000-000000000748', 'CLINICAL_NOTE_CREATE', 'Registrar notas clínicas append-only del paciente', 'CLINICAL', now())
ON CONFLICT (code) DO NOTHING;

CREATE OR REPLACE FUNCTION ensure_tenant_system_roles(target_tenant_id UUID)
RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO roles (id, tenant_id, name, description, system, created_at) VALUES
        (gen_random_uuid(), target_tenant_id, 'ADMINISTRADOR', 'Administración del tenant', true, now()),
        (gen_random_uuid(), target_tenant_id, 'VETERINARIO', 'Atención clínica veterinaria', true, now()),
        (gen_random_uuid(), target_tenant_id, 'RECEPCIONISTA', 'Atención y recepción', true, now()),
        (gen_random_uuid(), target_tenant_id, 'ALMACEN', 'Gestión operativa de almacén', true, now())
    ON CONFLICT DO NOTHING;

    INSERT INTO role_permissions (tenant_id, role_id, permission_id, assigned_at)
    SELECT r.tenant_id, r.id, p.id, now()
    FROM roles r
    JOIN permissions p ON
        (upper(r.name) = 'ADMINISTRADOR' AND p.code IN (
            'DASHBOARD_VIEW','USER_READ','USER_MANAGE','ROLE_READ','ROLE_MANAGE',
            'OWNER_READ','OWNER_CREATE','OWNER_UPDATE',
            'PATIENT_CREATE','PATIENT_READ','PATIENT_UPDATE',
            'APPOINTMENT_READ','APPOINTMENT_CREATE','APPOINTMENT_STATUS_UPDATE',
            'APPOINTMENT_RESCHEDULE','APPOINTMENT_CANCEL',
            'VACCINATION_READ','DEWORMING_READ','PROCEDURE_READ','TREATMENT_READ',
            'CLINICAL_DOCUMENT_READ','CLINICAL_DOCUMENT_UPLOAD','CLINICAL_NOTE_READ',
            'PRODUCT_READ','PRODUCT_CREATE','PRODUCT_UPDATE',
            'INVENTORY_READ','INVENTORY_ENTRY'
        ))
        OR (upper(r.name) = 'RECEPCIONISTA' AND p.code IN (
            'DASHBOARD_VIEW',
            'OWNER_READ','OWNER_CREATE','OWNER_UPDATE',
            'PATIENT_CREATE','PATIENT_READ','PATIENT_UPDATE',
            'APPOINTMENT_READ','APPOINTMENT_CREATE','APPOINTMENT_STATUS_UPDATE',
            'APPOINTMENT_RESCHEDULE','APPOINTMENT_CANCEL',
            'VACCINATION_READ','DEWORMING_READ'
        ))
        OR (upper(r.name) = 'VETERINARIO' AND p.code IN (
            'DASHBOARD_VIEW',
            'PATIENT_READ','PATIENT_UPDATE',
            'APPOINTMENT_READ','CONSULTATION_CREATE',
            'CONSULTATION_READ','CONSULTATION_UPDATE','CONSULTATION_FINALIZE',
            'CLINICAL_ADDENDUM_CREATE',
            'VACCINATION_READ','VACCINATION_CREATE','VACCINATION_UPDATE',
            'DEWORMING_READ','DEWORMING_CREATE','DEWORMING_UPDATE',
            'PROCEDURE_READ','PROCEDURE_CREATE','PROCEDURE_UPDATE',
            'PROCEDURE_EXECUTE','PROCEDURE_COMPLETE','PROCEDURE_FOLLOW_UP','PROCEDURE_CORRECT',
            'TREATMENT_READ','TREATMENT_CREATE','TREATMENT_UPDATE',
            'TREATMENT_FOLLOW_UP','TREATMENT_STATUS_MANAGE','TREATMENT_CORRECT',
            'CLINICAL_DOCUMENT_READ','CLINICAL_DOCUMENT_UPLOAD',
            'CLINICAL_NOTE_READ','CLINICAL_NOTE_CREATE',
            'PRODUCT_READ',
            'INVENTORY_READ'
        ))
        OR (upper(r.name) = 'ALMACEN' AND p.code IN (
            'DASHBOARD_VIEW',
            'PRODUCT_READ','PRODUCT_CREATE','PRODUCT_UPDATE',
            'INVENTORY_READ','INVENTORY_ENTRY'
        ))
    WHERE r.tenant_id = target_tenant_id AND r.system = true
    ON CONFLICT DO NOTHING;
END;
$$;

SELECT ensure_tenant_system_roles(id) FROM tenants;
