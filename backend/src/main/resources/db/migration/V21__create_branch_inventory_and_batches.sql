CREATE TABLE branch_inventories (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL,
    branch_id UUID NOT NULL,
    product_id UUID NOT NULL,
    current_stock NUMERIC(12, 3) NOT NULL DEFAULT 0,
    minimum_stock NUMERIC(12, 3) NOT NULL DEFAULT 0,
    maximum_stock NUMERIC(12, 3),
    version BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_branch_inventories_tenant_id_id UNIQUE (tenant_id, id),
    CONSTRAINT uk_branch_inventories_tenant_branch_product UNIQUE (tenant_id, branch_id, product_id),
    CONSTRAINT fk_branch_inventories_tenant FOREIGN KEY (tenant_id)
        REFERENCES tenants (id) ON DELETE RESTRICT,
    CONSTRAINT fk_branch_inventories_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES branches (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_branch_inventories_product FOREIGN KEY (tenant_id, product_id)
        REFERENCES products (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_branch_inventories_current_stock_non_negative CHECK (current_stock >= 0),
    CONSTRAINT ck_branch_inventories_minimum_stock_non_negative CHECK (minimum_stock >= 0),
    CONSTRAINT ck_branch_inventories_max_stock_valid CHECK (maximum_stock IS NULL OR maximum_stock >= minimum_stock)
);

CREATE INDEX idx_branch_inventories_tenant_branch ON branch_inventories (tenant_id, branch_id);
CREATE INDEX idx_branch_inventories_tenant_product ON branch_inventories (tenant_id, product_id);

CREATE TABLE product_batches (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL,
    branch_id UUID NOT NULL,
    product_id UUID NOT NULL,
    batch_number VARCHAR(100) NOT NULL,
    entry_date DATE NOT NULL,
    expiration_date DATE,
    initial_quantity NUMERIC(12, 3) NOT NULL,
    available_quantity NUMERIC(12, 3) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVO',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_product_batches_tenant_id_id UNIQUE (tenant_id, id),
    CONSTRAINT uk_product_batches_tenant_branch_product_batch UNIQUE (tenant_id, branch_id, product_id, batch_number),
    CONSTRAINT fk_product_batches_tenant FOREIGN KEY (tenant_id)
        REFERENCES tenants (id) ON DELETE RESTRICT,
    CONSTRAINT fk_product_batches_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES branches (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_product_batches_product FOREIGN KEY (tenant_id, product_id)
        REFERENCES products (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_product_batches_inventory FOREIGN KEY (tenant_id, branch_id, product_id)
        REFERENCES branch_inventories (tenant_id, branch_id, product_id) ON DELETE RESTRICT,
    CONSTRAINT ck_product_batches_batch_number_not_blank CHECK (btrim(batch_number) <> '' AND length(batch_number) <= 100),
    CONSTRAINT ck_product_batches_initial_qty_positive CHECK (initial_quantity > 0),
    CONSTRAINT ck_product_batches_available_qty_valid CHECK (available_quantity >= 0 AND available_quantity <= initial_quantity),
    CONSTRAINT ck_product_batches_status CHECK (status IN ('ACTIVO', 'AGOTADO', 'VENCIDO', 'RETIRADO'))
);

CREATE INDEX idx_product_batches_tenant_branch_prod ON product_batches (tenant_id, branch_id, product_id);
CREATE INDEX idx_product_batches_tenant_expiration ON product_batches (tenant_id, expiration_date);
CREATE INDEX idx_product_batches_status ON product_batches (tenant_id, status);

INSERT INTO permissions (id, code, description, module, created_at) VALUES
    ('00000000-0000-4000-8000-000000000723', 'INVENTORY_READ', 'Consultar existencias e inventario por sucursal del tenant', 'INVENTORY', now())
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
            'INVENTORY_READ'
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
            'INVENTORY_READ'
        ))
    WHERE r.tenant_id = target_tenant_id AND r.system = true
    ON CONFLICT DO NOTHING;
END;
$$;

SELECT ensure_tenant_system_roles(id) FROM tenants;
