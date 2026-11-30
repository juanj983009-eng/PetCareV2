-- V31: Seguimiento preventivo y recordatorios internos idempotentes (Fase 7)

CREATE TABLE internal_reminder_jobs (
    id UUID NOT NULL,
    tenant_id UUID NOT NULL REFERENCES tenants (id),
    branch_id UUID NOT NULL,
    patient_id UUID NOT NULL,
    source_type VARCHAR(30) NOT NULL,
    source_id UUID NOT NULL,
    due_date DATE NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDIENTE',
    linked_appointment_id UUID,
    summary_title VARCHAR(180) NOT NULL,
    owner_notifications_accepted BOOLEAN NOT NULL DEFAULT false,
    invalidated_reason VARCHAR(120),
    acknowledged_by UUID,
    acknowledged_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, id),
    CONSTRAINT fk_internal_reminders_branch_tenant
        FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_internal_reminders_patient_tenant
        FOREIGN KEY (tenant_id, patient_id) REFERENCES patients (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_internal_reminders_ack_user_tenant
        FOREIGN KEY (tenant_id, acknowledged_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_internal_reminders_source_type CHECK (
        source_type IN ('VACCINATION', 'DEWORMING', 'TREATMENT_CONTROL')
    ),
    CONSTRAINT ck_internal_reminders_status CHECK (
        status IN ('PENDIENTE', 'VENCIDO', 'ATENDIDO', 'ANULADO')
    ),
    CONSTRAINT uq_internal_reminders_idempotent_source UNIQUE (tenant_id, source_type, source_id, due_date)
);

CREATE INDEX idx_internal_reminders_tenant_branch_status
    ON internal_reminder_jobs (tenant_id, branch_id, status, due_date ASC);

CREATE TABLE owner_notification_drafts (
    id UUID NOT NULL,
    tenant_id UUID NOT NULL REFERENCES tenants (id),
    reminder_id UUID NOT NULL,
    patient_id UUID NOT NULL,
    owner_id UUID NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'PREPARADO_SIN_ENVIO',
    channel_placeholder VARCHAR(30) NOT NULL DEFAULT 'NONE',
    message_preview VARCHAR(300) NOT NULL,
    prepared_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (tenant_id, id),
    CONSTRAINT fk_owner_drafts_reminder_tenant
        FOREIGN KEY (tenant_id, reminder_id) REFERENCES internal_reminder_jobs (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_owner_drafts_patient_tenant
        FOREIGN KEY (tenant_id, patient_id) REFERENCES patients (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_owner_drafts_owner_tenant
        FOREIGN KEY (tenant_id, owner_id) REFERENCES owners (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_owner_drafts_user_tenant
        FOREIGN KEY (tenant_id, prepared_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT uq_owner_drafts_idempotent_reminder UNIQUE (tenant_id, reminder_id)
);

INSERT INTO permissions (id, code, description, module, created_at) VALUES
    ('00000000-0000-4000-8000-000000000749', 'NOTIFICATION_READ', 'Consultar resumen preventivo y recordatorios internos', 'NOTIFICATIONS', now()),
    ('00000000-0000-4000-8000-000000000750', 'NOTIFICATION_MANAGE', 'Sincronizar, atender y preparar avisos preventivos internos', 'NOTIFICATIONS', now())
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
            'NOTIFICATION_READ','NOTIFICATION_MANAGE',
            'PRODUCT_READ','PRODUCT_CREATE','PRODUCT_UPDATE',
            'INVENTORY_READ','INVENTORY_ENTRY'
        ))
        OR (upper(r.name) = 'RECEPCIONISTA' AND p.code IN (
            'DASHBOARD_VIEW',
            'OWNER_READ','OWNER_CREATE','OWNER_UPDATE',
            'PATIENT_CREATE','PATIENT_READ','PATIENT_UPDATE',
            'APPOINTMENT_READ','APPOINTMENT_CREATE','APPOINTMENT_STATUS_UPDATE',
            'APPOINTMENT_RESCHEDULE','APPOINTMENT_CANCEL',
            'VACCINATION_READ','DEWORMING_READ',
            'NOTIFICATION_READ','NOTIFICATION_MANAGE'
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
            'NOTIFICATION_READ','NOTIFICATION_MANAGE',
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
