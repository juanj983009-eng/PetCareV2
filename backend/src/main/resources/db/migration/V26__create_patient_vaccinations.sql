-- V26: Vacunacion clinica del paciente e integracion trazable con inventario (Fase 2)

CREATE TABLE patient_vaccinations (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants (id),
    patient_id UUID NOT NULL,
    branch_id UUID NOT NULL,
    consultation_id UUID,
    appointment_id UUID,
    veterinarian_id UUID,
    recorded_by UUID NOT NULL,
    updated_by UUID NOT NULL,
    vaccine_name VARCHAR(150) NOT NULL,
    manufacturer VARCHAR(100),
    product_id UUID,
    batch_id UUID,
    batch_number VARCHAR(100),
    expiration_date DATE,
    dose_quantity NUMERIC(12, 3),
    dose_unit VARCHAR(40),
    route VARCHAR(50),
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
    CONSTRAINT uk_patient_vaccinations_tenant_id_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_patient_vaccinations_patient_tenant
        FOREIGN KEY (tenant_id, patient_id) REFERENCES patients (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_vaccinations_branch_tenant
        FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_vaccinations_consultation_tenant
        FOREIGN KEY (tenant_id, consultation_id) REFERENCES consultations (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_vaccinations_appointment_tenant
        FOREIGN KEY (tenant_id, appointment_id) REFERENCES appointments (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_vaccinations_vet_tenant
        FOREIGN KEY (tenant_id, veterinarian_id) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_vaccinations_recorded_by_tenant
        FOREIGN KEY (tenant_id, recorded_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_vaccinations_updated_by_tenant
        FOREIGN KEY (tenant_id, updated_by) REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_vaccinations_product_tenant
        FOREIGN KEY (tenant_id, product_id) REFERENCES products (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_vaccinations_batch_tenant
        FOREIGN KEY (tenant_id, branch_id, product_id, batch_id)
        REFERENCES product_batches (tenant_id, branch_id, product_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_vaccinations_prescription_item_tenant
        FOREIGN KEY (tenant_id, prescription_item_id) REFERENCES prescription_items (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_patient_vaccinations_correction_of_tenant
        FOREIGN KEY (tenant_id, correction_of_id) REFERENCES patient_vaccinations (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_patient_vaccinations_name_not_blank CHECK (
        btrim(vaccine_name) <> '' AND length(btrim(vaccine_name)) <= 150
    ),
    CONSTRAINT ck_patient_vaccinations_dose_positive CHECK (
        dose_quantity IS NULL OR dose_quantity > 0
    ),
    CONSTRAINT ck_patient_vaccinations_origin CHECK (
        origin_type IN ('CONSULTA_CLINICA', 'DIRECTA_CLINICA', 'HISTORICO_EXTERNO')
    ),
    CONSTRAINT ck_patient_vaccinations_status CHECK (
        status IN ('PROGRAMADA', 'ADMINISTRADA', 'HISTORICA', 'CORREGIDA', 'ANULADA')
    ),
    CONSTRAINT ck_patient_vaccinations_external_no_inventory CHECK (
        origin_type <> 'HISTORICO_EXTERNO'
        OR (consume_inventory = false AND inventory_consumed = false AND prescription_item_id IS NULL)
    ),
    CONSTRAINT ck_patient_vaccinations_prescription_no_double_consume CHECK (
        prescription_item_id IS NULL OR (consume_inventory = false AND inventory_consumed = false)
    ),
    CONSTRAINT ck_patient_vaccinations_scheduled_no_consume CHECK (
        status <> 'PROGRAMADA' OR inventory_consumed = false
    )
);

CREATE INDEX idx_patient_vaccinations_tenant_patient_admin
    ON patient_vaccinations (tenant_id, patient_id, administered_at DESC, id);

CREATE INDEX idx_patient_vaccinations_tenant_next_due
    ON patient_vaccinations (tenant_id, patient_id, next_due_date ASC)
    WHERE next_due_date IS NOT NULL AND status IN ('ADMINISTRADA', 'HISTORICA', 'PROGRAMADA');

CREATE UNIQUE INDEX uk_patient_vaccinations_tenant_idempotency
    ON patient_vaccinations (tenant_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE UNIQUE INDEX uk_patient_vaccinations_prescription_item
    ON patient_vaccinations (tenant_id, prescription_item_id)
    WHERE prescription_item_id IS NOT NULL AND status <> 'ANULADA';

CREATE TABLE clinical_inventory_dispensations (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL REFERENCES tenants (id),
    source_type VARCHAR(30) NOT NULL,
    source_id UUID NOT NULL,
    branch_id UUID NOT NULL,
    product_id UUID NOT NULL,
    batch_id UUID,
    quantity NUMERIC(12, 3) NOT NULL,
    inventory_movement_id UUID NOT NULL,
    dispensed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_clinical_dispensations_tenant_id_id UNIQUE (tenant_id, id),
    CONSTRAINT uk_clinical_dispensations_source_movement UNIQUE (tenant_id, source_type, source_id, inventory_movement_id),
    CONSTRAINT fk_clinical_dispensations_branch_tenant
        FOREIGN KEY (tenant_id, branch_id) REFERENCES branches (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_clinical_dispensations_product_tenant
        FOREIGN KEY (tenant_id, product_id) REFERENCES products (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_clinical_dispensations_batch_tenant
        FOREIGN KEY (tenant_id, branch_id, product_id, batch_id)
        REFERENCES product_batches (tenant_id, branch_id, product_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_clinical_dispensations_movement_tenant
        FOREIGN KEY (tenant_id, inventory_movement_id) REFERENCES inventory_movements (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_clinical_dispensations_source_type CHECK (
        source_type IN ('VACCINATION', 'DEWORMING', 'PROCEDURE')
    ),
    CONSTRAINT ck_clinical_dispensations_quantity_positive CHECK (quantity > 0)
);

CREATE INDEX idx_clinical_dispensations_tenant_source
    ON clinical_inventory_dispensations (tenant_id, source_type, source_id);

INSERT INTO permissions (id, code, description, module, created_at) VALUES
    ('00000000-0000-4000-8000-000000000726', 'VACCINATION_READ', 'Consultar vacunaciones del paciente', 'CLINICAL', now()),
    ('00000000-0000-4000-8000-000000000727', 'VACCINATION_CREATE', 'Registrar vacunaciones del paciente', 'CLINICAL', now()),
    ('00000000-0000-4000-8000-000000000728', 'VACCINATION_UPDATE', 'Corregir o actualizar vacunaciones del paciente', 'CLINICAL', now())
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (tenant_id, role_id, permission_id, assigned_at)
SELECT r.tenant_id, r.id, p.id, now()
FROM roles r
JOIN permissions p ON
    (upper(r.name) IN ('ADMINISTRADOR', 'RECEPCIONISTA') AND p.code = 'VACCINATION_READ')
    OR (upper(r.name) = 'VETERINARIO' AND p.code IN ('VACCINATION_READ', 'VACCINATION_CREATE', 'VACCINATION_UPDATE'))
WHERE r.system = true
ON CONFLICT DO NOTHING;
