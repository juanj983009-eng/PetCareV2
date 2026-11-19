ALTER TABLE product_batches
    ADD CONSTRAINT uk_product_batches_tenant_branch_product_id
    UNIQUE (tenant_id, branch_id, product_id, id);

CREATE TABLE inventory_movements (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL,
    branch_id UUID NOT NULL,
    product_id UUID NOT NULL,
    batch_id UUID,
    type VARCHAR(40) NOT NULL,
    quantity NUMERIC(12, 3) NOT NULL,
    sign SMALLINT NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    reference_type VARCHAR(50),
    reference_id UUID,
    user_id UUID NOT NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_inventory_movements_tenant_id_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_inventory_movements_tenant FOREIGN KEY (tenant_id)
        REFERENCES tenants (id) ON DELETE RESTRICT,
    CONSTRAINT fk_inventory_movements_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES branches (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_inventory_movements_product FOREIGN KEY (tenant_id, product_id)
        REFERENCES products (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_inventory_movements_user FOREIGN KEY (tenant_id, user_id)
        REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_inventory_movements_batch FOREIGN KEY (tenant_id, branch_id, product_id, batch_id)
        REFERENCES product_batches (tenant_id, branch_id, product_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_inventory_movements_quantity_positive CHECK (quantity > 0),
    CONSTRAINT ck_inventory_movements_sign CHECK (sign IN (1, -1)),
    CONSTRAINT ck_inventory_movements_type CHECK (btrim(type) <> '' AND length(type) <= 40)
);

CREATE INDEX idx_inventory_movements_tenant_branch ON inventory_movements (tenant_id, branch_id);
CREATE INDEX idx_inventory_movements_tenant_product ON inventory_movements (tenant_id, product_id);
CREATE INDEX idx_inventory_movements_tenant_batch ON inventory_movements (tenant_id, batch_id);
CREATE INDEX idx_inventory_movements_tenant_occurred ON inventory_movements (tenant_id, occurred_at DESC);

CREATE OR REPLACE FUNCTION reject_inventory_movement_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION 'Inventory movements are append-only'
        USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER trg_inventory_movements_append_only
BEFORE UPDATE OR DELETE OR TRUNCATE ON inventory_movements
FOR EACH STATEMENT
EXECUTE FUNCTION reject_inventory_movement_mutation();

INSERT INTO permissions (id, code, description, module, created_at) VALUES
    ('00000000-0000-4000-8000-000000000724', 'INVENTORY_ENTRY', 'Registrar entradas de inventario y lotes en la sucursal', 'INVENTORY', now())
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
            'INVENTORY_READ', 'INVENTORY_ENTRY'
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
            'PRODUCT_READ',
            'INVENTORY_READ'
        ))
        OR (upper(r.name) = 'ALMACEN' AND p.code IN (
            'DASHBOARD_VIEW',
            'PRODUCT_READ','PRODUCT_CREATE','PRODUCT_UPDATE',
            'INVENTORY_READ', 'INVENTORY_ENTRY'
        ))
    WHERE r.tenant_id = target_tenant_id AND r.system = true
    ON CONFLICT DO NOTHING;
END;
$$;

SELECT ensure_tenant_system_roles(id) FROM tenants;
