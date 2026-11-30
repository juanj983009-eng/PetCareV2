-- V27: Desparasitacion clinica del paciente e integracion trazable con inventario (Fase 2)

CREATE TABLE patient_dewormings (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants (id),
    patient_id UUID NOT NULL,
    branch_id UUID NOT NULL,
    consultation_id UUID,
    veterinarian_id UUID,
    recorded_by UUID NOT NULL,
    updated_by UUID NOT NULL,
    deworming_type VARCHAR(20) NOT NULL,
    product_name VARCHAR(150) NOT NULL,
    active_ingredient VARCHAR(150),
    product_id UUID,
    batch_id UUID,
    batch_number VARCHAR(100),
    expiration_date DATE,
    dose_quantity NUMERIC(12, 3),
    dose_unit VARCHAR(40),
    route VARCHAR(50),
    reference_weight_kg NUMERIC(6, 2),
    administered_at TIMESTAMPTZ NOT NULL,
    next_due_date DATE,
    adverse_reactions TEXT,
    notes TEXT,
    origin_type VARCHAR(30) NOT NULL,
    external_source VARCHAR(150),
    status VARCHAR(20) NOT NULL DEFAULT 'ADMINISTRADA',
    prescription_item_id UUID,
    consume_inventory BOOLEAN NOT NULL DEFAULT false,
    inventory_consumed BOOLEAN NOT NULL DEFAULT false,
    inventory_consumed_at TIMESTAMPTZ,
    idempotency_key VARCHAR(100),
    correction_of_id UUID,
    correction_reason VARCHAR(250),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_patient_dewormings_tenant_id_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_patient_dewormings_patient_tenant
        FOREIGN KEY (tenant_id, patient_id) REFERENCES patients (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_dewormings_branch_tenant
        FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_dewormings_consultation_tenant
        FOREIGN KEY (tenant_id, consultation_id) REFERENCES consultations (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_dewormings_vet_tenant
        FOREIGN KEY (tenant_id, veterinarian_id) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_dewormings_recorded_by_tenant
        FOREIGN KEY (tenant_id, recorded_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_dewormings_updated_by_tenant
        FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_dewormings_product_tenant
        FOREIGN KEY (tenant_id, product_id) REFERENCES products (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_dewormings_batch_tenant
        FOREIGN KEY (tenant_id, branch_id, product_id, batch_id)
        REFERENCES product_batches (tenant_id, branch_id, product_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_dewormings_prescription_item_tenant
        FOREIGN KEY (tenant_id, prescription_item_id) REFERENCES prescription_items (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_dewormings_correction_of_tenant
        FOREIGN KEY (tenant_id, correction_of_id) REFERENCES patient_dewormings (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_patient_dewormings_type CHECK (
        deworming_type IN ('INTERNA', 'EXTERNA', 'MIXTA', 'OTRA')
    ),
    CONSTRAINT ck_patient_dewormings_name_not_blank CHECK (
        btrim(product_name) <> '' AND length(btrim(product_name)) <= 150
    ),
    CONSTRAINT ck_patient_dewormings_dose_positive CHECK (
        dose_quantity IS NULL OR dose_quantity > 0
    ),
    CONSTRAINT ck_patient_dewormings_weight_positive CHECK (
        reference_weight_kg IS NULL OR reference_weight_kg > 0
    ),
    CONSTRAINT ck_patient_dewormings_origin CHECK (
        origin_type IN ('CONSULTA_CLINICA', 'DIRECTA_CLINICA', 'HISTORICO_EXTERNO')
    ),
    CONSTRAINT ck_patient_dewormings_status CHECK (
        status IN ('PROGRAMADA', 'ADMINISTRADA', 'HISTORICA', 'CORREGIDA', 'ANULADA')
    ),
    CONSTRAINT ck_patient_dewormings_external_no_inventory CHECK (
        origin_type <> 'HISTORICO_EXTERNO'
        OR (consume_inventory = false AND inventory_consumed = false AND prescription_item_id IS NULL)
    ),
    CONSTRAINT ck_patient_dewormings_prescription_no_double_consume CHECK (
        prescription_item_id IS NULL OR (consume_inventory = false AND inventory_consumed = false)
    ),
    CONSTRAINT ck_patient_dewormings_scheduled_no_consume CHECK (
        status <> 'PROGRAMADA' OR inventory_consumed = false
    )
);

CREATE INDEX idx_patient_dewormings_tenant_patient_admin
    ON patient_dewormings (tenant_id, patient_id, administered_at DESC, id);

CREATE INDEX idx_patient_dewormings_tenant_next_due
    ON patient_dewormings (tenant_id, patient_id, next_due_date ASC)
    WHERE next_due_date IS NOT NULL AND status IN ('ADMINISTRADA', 'HISTORICA', 'PROGRAMADA');

CREATE UNIQUE INDEX uk_patient_dewormings_tenant_idempotency
    ON patient_dewormings (tenant_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX uk_patient_dewormings_prescription_item
    ON patient_dewormings (tenant_id, prescription_item_id)
    WHERE prescription_item_id IS NOT NULL AND status <> 'ANULADA';

INSERT INTO permissions (id, code, description, module, created_at) VALUES
    ('00000000-0000-4000-8000-000000000729', 'DEWORMING_READ', 'Consultar desparasitaciones del paciente', 'CLINICAL', now()),
    ('00000000-0000-4000-8000-000000000730', 'DEWORMING_CREATE', 'Registrar desparasitaciones del paciente', 'CLINICAL', now()),
    ('00000000-0000-4000-8000-000000000731', 'DEWORMING_UPDATE', 'Corregir o actualizar desparasitaciones del paciente', 'CLINICAL', now())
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
            'VACCINATION_READ','DEWORMING_READ',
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
