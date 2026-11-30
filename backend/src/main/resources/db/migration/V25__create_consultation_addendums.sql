-- V25: Adendas clinicas inmutables sobre consultas finalizadas (Fase 1)

CREATE TABLE consultation_addendums (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants (id),
    consultation_id UUID NOT NULL,
    author_user_id UUID NOT NULL,
    reason VARCHAR(250) NOT NULL,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_consultation_addendums_tenant_id_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_consultation_addendums_consultation_tenant
        FOREIGN KEY (tenant_id, consultation_id) REFERENCES consultations (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_consultation_addendums_author_tenant
        FOREIGN KEY (tenant_id, author_user_id) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_consultation_addendums_reason_not_blank CHECK (
        btrim(reason) <> '' AND length(btrim(reason)) <= 250
    ),
    CONSTRAINT ck_consultation_addendums_content_not_blank CHECK (
        btrim(content) <> '' AND length(content) <= 4000
    )
);

CREATE INDEX idx_consultation_addendums_tenant_consultation_created
    ON consultation_addendums (tenant_id, consultation_id, created_at ASC, id);

CREATE OR REPLACE FUNCTION reject_consultation_addendum_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'Consultation addendums are append-only'
        USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER trg_consultation_addendums_append_only
BEFORE UPDATE OR DELETE OR TRUNCATE ON consultation_addendums
FOR EACH STATEMENT
EXECUTE FUNCTION reject_consultation_addendum_mutation();

INSERT INTO permissions (id, code, description, module, created_at) VALUES
    ('00000000-0000-4000-8000-000000000725', 'CLINICAL_ADDENDUM_CREATE', 'Registrar adendas clínicas sobre consultas finalizadas', 'CLINICAL', now())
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
            'PRODUCT_READ','PRODUCT_CREATE','PRODUCT_UPDATE',
            'INVENTORY_READ','INVENTORY_ENTRY'
        ))
        OR (upper(r.name) = 'RECEPCIONISTA' AND p.code IN (
            'DASHBOARD_VIEW',
            'OWNER_READ','OWNER_CREATE','OWNER_UPDATE',
            'PATIENT_CREATE','PATIENT_READ','PATIENT_UPDATE',
            'APPOINTMENT_READ','APPOINTMENT_CREATE','APPOINTMENT_STATUS_UPDATE',
            'APPOINTMENT_RESCHEDULE','APPOINTMENT_CANCEL'
        ))
        OR (upper(r.name) = 'VETERINARIO' AND p.code IN (
            'DASHBOARD_VIEW',
            'PATIENT_READ','PATIENT_UPDATE',
            'APPOINTMENT_READ','CONSULTATION_CREATE',
            'CONSULTATION_READ','CONSULTATION_UPDATE','CONSULTATION_FINALIZE',
            'CLINICAL_ADDENDUM_CREATE',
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
