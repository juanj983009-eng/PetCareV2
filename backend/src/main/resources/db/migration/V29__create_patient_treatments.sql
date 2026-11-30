-- V29: Tratamientos longitudinales, vinculación clínica y seguimientos append-only (Fase 4)

CREATE TABLE patient_treatments (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants (id),
    patient_id UUID NOT NULL,
    branch_id UUID NOT NULL,
    consultation_id UUID,
    procedure_id UUID,
    next_control_appointment_id UUID,
    responsible_veterinarian_id UUID,
    treatment_name VARCHAR(180) NOT NULL,
    clinical_objective VARCHAR(300),
    description TEXT,
    origin_type VARCHAR(30) NOT NULL,
    external_source VARCHAR(150),
    start_date DATE,
    expected_end_date DATE,
    actual_end_date DATE,
    next_follow_up_date DATE,
    status VARCHAR(20) NOT NULL DEFAULT 'PLANIFICADO',
    status_reason VARCHAR(250),
    started_at TIMESTAMPTZ,
    started_by UUID,
    suspended_at TIMESTAMPTZ,
    suspended_by UUID,
    completed_at TIMESTAMPTZ,
    completed_by UUID,
    cancelled_at TIMESTAMPTZ,
    cancelled_by UUID,
    recorded_by UUID NOT NULL,
    updated_by UUID NOT NULL,
    idempotency_key VARCHAR(100),
    version INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_patient_treatments_tenant_id_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_patient_treatments_patient_tenant
        FOREIGN KEY (tenant_id, patient_id) REFERENCES patients (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_treatments_branch_tenant
        FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_treatments_consultation_tenant
        FOREIGN KEY (tenant_id, consultation_id) REFERENCES consultations (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_treatments_procedure_tenant
        FOREIGN KEY (tenant_id, procedure_id) REFERENCES patient_procedures (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_treatments_appointment_tenant
        FOREIGN KEY (tenant_id, next_control_appointment_id) REFERENCES appointments (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_treatments_vet_tenant
        FOREIGN KEY (tenant_id, responsible_veterinarian_id) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_treatments_started_by_tenant
        FOREIGN KEY (tenant_id, started_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_treatments_suspended_by_tenant
        FOREIGN KEY (tenant_id, suspended_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_treatments_completed_by_tenant
        FOREIGN KEY (tenant_id, completed_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_treatments_cancelled_by_tenant
        FOREIGN KEY (tenant_id, cancelled_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_treatments_recorded_by_tenant
        FOREIGN KEY (tenant_id, recorded_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_treatments_updated_by_tenant
        FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_patient_treatments_name_not_blank CHECK (
        btrim(treatment_name) <> '' AND length(btrim(treatment_name)) <= 180
    ),
    CONSTRAINT ck_patient_treatments_status CHECK (
        status IN ('PLANIFICADO', 'ACTIVO', 'SUSPENDIDO', 'FINALIZADO', 'CANCELADO')
    ),
    CONSTRAINT ck_patient_treatments_origin CHECK (
        origin_type IN ('CONSULTA_CLINICA', 'DIRECTA_CLINICA', 'HISTORICO_EXTERNO')
    ),
    CONSTRAINT ck_patient_treatments_expected_dates CHECK (
        expected_end_date IS NULL OR start_date IS NULL OR expected_end_date >= start_date
    ),
    CONSTRAINT ck_patient_treatments_actual_dates CHECK (
        actual_end_date IS NULL OR start_date IS NULL OR actual_end_date >= start_date
    ),
    CONSTRAINT ck_patient_treatments_suspended_reason CHECK (
        status <> 'SUSPENDIDO'
        OR (suspended_at IS NOT NULL AND suspended_by IS NOT NULL
            AND status_reason IS NOT NULL AND btrim(status_reason) <> '')
    ),
    CONSTRAINT ck_patient_treatments_cancelled_reason CHECK (
        status <> 'CANCELADO'
        OR (cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL
            AND status_reason IS NOT NULL AND btrim(status_reason) <> '')
    ),
    CONSTRAINT ck_patient_treatments_completed CHECK (
        status <> 'FINALIZADO'
        OR (completed_at IS NOT NULL AND completed_by IS NOT NULL)
    )
);

CREATE INDEX idx_patient_treatments_tenant_patient_timeline
    ON patient_treatments (tenant_id, patient_id, COALESCE(start_date, (created_at AT TIME ZONE 'UTC')::date) DESC, created_at DESC, id);

CREATE INDEX idx_patient_treatments_tenant_next_follow_up
    ON patient_treatments (tenant_id, next_follow_up_date ASC)
    WHERE next_follow_up_date IS NOT NULL AND status IN ('PLANIFICADO', 'ACTIVO', 'SUSPENDIDO');

CREATE UNIQUE INDEX uk_patient_treatments_tenant_idempotency
    ON patient_treatments (tenant_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE TABLE patient_treatment_prescriptions (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants (id),
    treatment_id UUID NOT NULL,
    prescription_id UUID NOT NULL,
    linked_by UUID NOT NULL,
    linked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    notes VARCHAR(250),
    CONSTRAINT uk_treatment_prescriptions_tenant_id_id UNIQUE (tenant_id, id),
    CONSTRAINT uk_treatment_prescriptions_unique UNIQUE (tenant_id, treatment_id, prescription_id),
    CONSTRAINT fk_treatment_presc_treatment_tenant
        FOREIGN KEY (tenant_id, treatment_id) REFERENCES patient_treatments (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_treatment_presc_prescription_tenant
        FOREIGN KEY (tenant_id, prescription_id) REFERENCES prescriptions (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_treatment_presc_user_tenant
        FOREIGN KEY (tenant_id, linked_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_treatment_prescriptions_tenant_treatment
    ON patient_treatment_prescriptions (tenant_id, treatment_id, linked_at ASC);

CREATE TABLE patient_treatment_diagnoses (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants (id),
    treatment_id UUID NOT NULL,
    diagnosis_id UUID NOT NULL,
    linked_by UUID NOT NULL,
    linked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_treatment_diagnoses_tenant_id_id UNIQUE (tenant_id, id),
    CONSTRAINT uk_treatment_diagnoses_unique UNIQUE (tenant_id, treatment_id, diagnosis_id),
    CONSTRAINT fk_treatment_diag_treatment_tenant
        FOREIGN KEY (tenant_id, treatment_id) REFERENCES patient_treatments (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_treatment_diag_diagnosis_tenant
        FOREIGN KEY (tenant_id, diagnosis_id) REFERENCES diagnoses (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_treatment_diag_user_tenant
        FOREIGN KEY (tenant_id, linked_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_treatment_diagnoses_tenant_treatment
    ON patient_treatment_diagnoses (tenant_id, treatment_id, linked_at ASC);

CREATE TABLE patient_treatment_follow_ups (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants (id),
    treatment_id UUID NOT NULL,
    consultation_id UUID,
    responsible_veterinarian_id UUID,
    follow_up_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    evolution_status VARCHAR(30) NOT NULL,
    clinical_observations TEXT NOT NULL,
    owner_reported_notes TEXT,
    reported_compliance VARCHAR(30) NOT NULL DEFAULT 'NO_REPORTADO',
    adverse_reactions TEXT,
    indicated_changes TEXT,
    next_follow_up_date DATE,
    recorded_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_treatment_follow_ups_tenant_id_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_treatment_follow_ups_treatment_tenant
        FOREIGN KEY (tenant_id, treatment_id) REFERENCES patient_treatments (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_treatment_follow_ups_consultation_tenant
        FOREIGN KEY (tenant_id, consultation_id) REFERENCES consultations (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_treatment_follow_ups_vet_tenant
        FOREIGN KEY (tenant_id, responsible_veterinarian_id) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_treatment_follow_ups_recorded_by_tenant
        FOREIGN KEY (tenant_id, recorded_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_treatment_follow_ups_evolution CHECK (
        evolution_status IN ('MEJORIA', 'ESTABLE', 'SIN_CAMBIOS', 'EMPEORAMIENTO', 'REACCION_ADVERSA', 'ALTA_SUGERIDA')
    ),
    CONSTRAINT ck_treatment_follow_ups_compliance CHECK (
        reported_compliance IN ('COMPLETO', 'PARCIAL', 'BAJO', 'NO_REPORTADO')
    ),
    CONSTRAINT ck_treatment_follow_ups_obs_not_blank CHECK (
        btrim(clinical_observations) <> ''
    )
);

CREATE INDEX idx_treatment_follow_ups_tenant_treatment
    ON patient_treatment_follow_ups (tenant_id, treatment_id, follow_up_at DESC, id);

CREATE TABLE patient_treatment_corrections (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants (id),
    treatment_id UUID NOT NULL,
    corrected_by UUID NOT NULL,
    correction_reason VARCHAR(250) NOT NULL,
    previous_snapshot JSONB NOT NULL,
    new_snapshot JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_treatment_corrections_tenant_id_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_treatment_corrections_treatment_tenant
        FOREIGN KEY (tenant_id, treatment_id) REFERENCES patient_treatments (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_treatment_corrections_user_tenant
        FOREIGN KEY (tenant_id, corrected_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_treatment_corrections_reason_not_blank CHECK (
        btrim(correction_reason) <> '' AND length(btrim(correction_reason)) <= 250
    )
);

CREATE INDEX idx_treatment_corrections_tenant_treatment
    ON patient_treatment_corrections (tenant_id, treatment_id, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_treatment_history_mutation()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Los registros historicos de tratamientos clinicos son inmutables (append-only).';
END;
$$;

CREATE TRIGGER trg_treatment_follow_ups_append_only
    BEFORE UPDATE OR DELETE OR TRUNCATE ON patient_treatment_follow_ups
    FOR EACH STATEMENT
    EXECUTE FUNCTION prevent_treatment_history_mutation();

CREATE TRIGGER trg_treatment_corrections_append_only
    BEFORE UPDATE OR DELETE OR TRUNCATE ON patient_treatment_corrections
    FOR EACH STATEMENT
    EXECUTE FUNCTION prevent_treatment_history_mutation();

INSERT INTO permissions (id, code, description, module, created_at) VALUES
    ('00000000-0000-4000-8000-000000000739', 'TREATMENT_READ', 'Consultar tratamientos longitudinales y seguimientos del paciente', 'CLINICAL', now()),
    ('00000000-0000-4000-8000-000000000740', 'TREATMENT_CREATE', 'Registrar tratamientos clinicos longitudinales', 'CLINICAL', now()),
    ('00000000-0000-4000-8000-000000000741', 'TREATMENT_UPDATE', 'Actualizar tratamientos activos o planificados y vincular prescripciones', 'CLINICAL', now()),
    ('00000000-0000-4000-8000-000000000742', 'TREATMENT_FOLLOW_UP', 'Registrar seguimientos clinicos de tratamientos', 'CLINICAL', now()),
    ('00000000-0000-4000-8000-000000000743', 'TREATMENT_STATUS_MANAGE', 'Iniciar, suspender, finalizar o cancelar tratamientos clinicos', 'CLINICAL', now()),
    ('00000000-0000-4000-8000-000000000744', 'TREATMENT_CORRECT', 'Registrar correcciones trazables sobre tratamientos clinicos', 'CLINICAL', now())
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
