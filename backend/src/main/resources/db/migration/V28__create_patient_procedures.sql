-- V28: Procedimientos clinicos, cirugias, materiales e historial de seguimiento (Fase 3)

CREATE TABLE patient_procedures (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants (id),
    patient_id UUID NOT NULL,
    branch_id UUID NOT NULL,
    consultation_id UUID,
    appointment_id UUID,
    procedure_type VARCHAR(40) NOT NULL,
    procedure_name VARCHAR(180) NOT NULL,
    description TEXT,
    clinical_indication TEXT,
    responsible_veterinarian_id UUID,
    recorded_by UUID NOT NULL,
    updated_by UUID NOT NULL,
    scheduled_for TIMESTAMPTZ,
    started_at TIMESTAMPTZ,
    started_by UUID,
    completed_at TIMESTAMPTZ,
    completed_by UUID,
    cancelled_at TIMESTAMPTZ,
    cancelled_by UUID,
    cancellation_reason VARCHAR(250),
    status VARCHAR(20) NOT NULL DEFAULT 'PROGRAMADO',
    follow_up_status VARCHAR(30) NOT NULL DEFAULT 'SIN_SEGUIMIENTO',
    anesthesia_protocol TEXT,
    asa_risk_classification VARCHAR(30),
    surgical_approach TEXT,
    pre_observations TEXT,
    findings TEXT,
    results TEXT,
    complications TEXT,
    post_op_instructions TEXT,
    next_follow_up_date DATE,
    origin_type VARCHAR(30) NOT NULL,
    external_source VARCHAR(150),
    inventory_consumed BOOLEAN NOT NULL DEFAULT false,
    inventory_consumed_at TIMESTAMPTZ,
    idempotency_key VARCHAR(100),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_patient_procedures_tenant_id_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_patient_procedures_patient_tenant
        FOREIGN KEY (tenant_id, patient_id) REFERENCES patients (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_procedures_branch_tenant
        FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_procedures_consultation_tenant
        FOREIGN KEY (tenant_id, consultation_id) REFERENCES consultations (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_procedures_appointment_tenant
        FOREIGN KEY (tenant_id, appointment_id) REFERENCES appointments (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_procedures_vet_tenant
        FOREIGN KEY (tenant_id, responsible_veterinarian_id) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_procedures_recorded_by_tenant
        FOREIGN KEY (tenant_id, recorded_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_procedures_updated_by_tenant
        FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_procedures_started_by_tenant
        FOREIGN KEY (tenant_id, started_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_procedures_completed_by_tenant
        FOREIGN KEY (tenant_id, completed_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_procedures_cancelled_by_tenant
        FOREIGN KEY (tenant_id, cancelled_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_patient_procedures_type CHECK (
        procedure_type IN (
            'CIRUGIA',
            'ESTERILIZACION',
            'CURACION',
            'ODONTOLOGIA',
            'PROCEDIMIENTO_DIAGNOSTICO',
            'SUTURA',
            'OTRO'
        )
    ),
    CONSTRAINT ck_patient_procedures_name_not_blank CHECK (
        btrim(procedure_name) <> '' AND length(btrim(procedure_name)) <= 180
    ),
    CONSTRAINT ck_patient_procedures_status CHECK (
        status IN ('PROGRAMADO', 'EN_EJECUCION', 'REALIZADO', 'CANCELADO')
    ),
    CONSTRAINT ck_patient_procedures_follow_up_status CHECK (
        follow_up_status IN ('SIN_SEGUIMIENTO', 'EN_SEGUIMIENTO', 'OBSERVACION_REQUERIDA', 'ALTA_CLINICA')
    ),
    CONSTRAINT ck_patient_procedures_origin CHECK (
        origin_type IN ('CONSULTA_CLINICA', 'DIRECTA_CLINICA', 'HISTORICO_EXTERNO')
    ),
    CONSTRAINT ck_patient_procedures_external_no_inventory CHECK (
        origin_type <> 'HISTORICO_EXTERNO'
        OR (status = 'REALIZADO' AND inventory_consumed = false)
    ),
    CONSTRAINT ck_patient_procedures_scheduled_no_consume CHECK (
        status <> 'PROGRAMADO' OR inventory_consumed = false
    ),
    CONSTRAINT ck_patient_procedures_cancelled_reason CHECK (
        status <> 'CANCELADO'
        OR (cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL
            AND cancellation_reason IS NOT NULL AND btrim(cancellation_reason) <> '')
    )
);

CREATE INDEX idx_patient_procedures_tenant_patient_timeline
    ON patient_procedures (tenant_id, patient_id, COALESCE(completed_at, scheduled_for, created_at) DESC, id);

CREATE INDEX idx_patient_procedures_tenant_follow_up
    ON patient_procedures (tenant_id, patient_id, next_follow_up_date ASC)
    WHERE next_follow_up_date IS NOT NULL AND status = 'REALIZADO';

CREATE UNIQUE INDEX uk_patient_procedures_tenant_idempotency
    ON patient_procedures (tenant_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE TABLE patient_procedure_materials (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants (id),
    procedure_id UUID NOT NULL,
    product_id UUID NOT NULL,
    batch_id UUID,
    batch_number VARCHAR(100),
    quantity NUMERIC(12, 3) NOT NULL,
    unit_of_measure VARCHAR(40),
    prescription_item_id UUID,
    consume_inventory BOOLEAN NOT NULL DEFAULT true,
    inventory_consumed BOOLEAN NOT NULL DEFAULT false,
    inventory_consumed_at TIMESTAMPTZ,
    notes TEXT,
    recorded_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_proc_materials_tenant_id_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_proc_materials_procedure_tenant
        FOREIGN KEY (tenant_id, procedure_id) REFERENCES patient_procedures (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_proc_materials_product_tenant
        FOREIGN KEY (tenant_id, product_id) REFERENCES products (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_proc_materials_presc_item_tenant
        FOREIGN KEY (tenant_id, prescription_item_id) REFERENCES prescription_items (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_proc_materials_recorded_by_tenant
        FOREIGN KEY (tenant_id, recorded_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_proc_materials_qty_positive CHECK (quantity > 0),
    CONSTRAINT ck_proc_materials_prescription_no_double_consume CHECK (
        prescription_item_id IS NULL OR (consume_inventory = false AND inventory_consumed = false)
    )
);

CREATE INDEX idx_proc_materials_tenant_procedure
    ON patient_procedure_materials (tenant_id, procedure_id, created_at ASC);

CREATE UNIQUE INDEX uk_proc_materials_prescription_item
    ON patient_procedure_materials (tenant_id, prescription_item_id)
    WHERE prescription_item_id IS NOT NULL;

CREATE TABLE patient_procedure_follow_ups (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants (id),
    procedure_id UUID NOT NULL,
    follow_up_status VARCHAR(30) NOT NULL,
    recovery_notes TEXT NOT NULL,
    complications TEXT,
    post_op_instructions TEXT,
    next_follow_up_date DATE,
    recorded_by UUID NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_proc_follow_ups_tenant_id_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_proc_follow_ups_procedure_tenant
        FOREIGN KEY (tenant_id, procedure_id) REFERENCES patient_procedures (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_proc_follow_ups_recorded_by_tenant
        FOREIGN KEY (tenant_id, recorded_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_proc_follow_ups_status CHECK (
        follow_up_status IN ('SIN_SEGUIMIENTO', 'EN_SEGUIMIENTO', 'OBSERVACION_REQUERIDA', 'ALTA_CLINICA')
    ),
    CONSTRAINT ck_proc_follow_ups_notes_not_blank CHECK (
        btrim(recovery_notes) <> ''
    )
);

CREATE INDEX idx_proc_follow_ups_tenant_procedure
    ON patient_procedure_follow_ups (tenant_id, procedure_id, recorded_at DESC, id);

CREATE TABLE patient_procedure_corrections (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants (id),
    procedure_id UUID NOT NULL,
    corrected_by UUID NOT NULL,
    correction_reason VARCHAR(250) NOT NULL,
    previous_snapshot JSONB NOT NULL,
    new_snapshot JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_proc_corrections_tenant_id_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_proc_corrections_procedure_tenant
        FOREIGN KEY (tenant_id, procedure_id) REFERENCES patient_procedures (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_proc_corrections_user_tenant
        FOREIGN KEY (tenant_id, corrected_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_proc_corrections_reason_not_blank CHECK (
        btrim(correction_reason) <> '' AND length(btrim(correction_reason)) <= 250
    )
);

CREATE INDEX idx_proc_corrections_tenant_procedure
    ON patient_procedure_corrections (tenant_id, procedure_id, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_procedure_history_mutation()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Los registros historicos de procedimientos clinicos son inmutables (append-only).';
END;
$$;

CREATE TRIGGER trg_proc_follow_ups_append_only
    BEFORE UPDATE OR DELETE OR TRUNCATE ON patient_procedure_follow_ups
    FOR EACH STATEMENT
    EXECUTE FUNCTION prevent_procedure_history_mutation();

CREATE TRIGGER trg_proc_corrections_append_only
    BEFORE UPDATE OR DELETE OR TRUNCATE ON patient_procedure_corrections
    FOR EACH STATEMENT
    EXECUTE FUNCTION prevent_procedure_history_mutation();

INSERT INTO permissions (id, code, description, module, created_at) VALUES
    ('00000000-0000-4000-8000-000000000732', 'PROCEDURE_READ', 'Consultar procedimientos clinicos y cirugias del paciente', 'CLINICAL', now()),
    ('00000000-0000-4000-8000-000000000733', 'PROCEDURE_CREATE', 'Registrar o programar procedimientos clinicos y cirugias', 'CLINICAL', now()),
    ('00000000-0000-4000-8000-000000000734', 'PROCEDURE_UPDATE', 'Actualizar o cancelar procedimientos programados', 'CLINICAL', now()),
    ('00000000-0000-4000-8000-000000000735', 'PROCEDURE_EXECUTE', 'Iniciar la ejecucion clinica de procedimientos', 'CLINICAL', now()),
    ('00000000-0000-4000-8000-000000000736', 'PROCEDURE_COMPLETE', 'Finalizar procedimientos clinicos y registrar consumo de materiales', 'CLINICAL', now()),
    ('00000000-0000-4000-8000-000000000737', 'PROCEDURE_FOLLOW_UP', 'Registrar seguimiento posterior de procedimientos clinicos', 'CLINICAL', now()),
    ('00000000-0000-4000-8000-000000000738', 'PROCEDURE_CORRECT', 'Registrar correcciones trazables sobre procedimientos realizados', 'CLINICAL', now())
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
            'VACCINATION_READ','DEWORMING_READ','PROCEDURE_READ',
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
