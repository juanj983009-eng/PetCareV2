CREATE TABLE inventory_physical_counts (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL,
    branch_id UUID NOT NULL,
    user_id UUID NOT NULL,
    client_request_id UUID,
    reason TEXT,
    total_items INT NOT NULL,
    items_with_difference INT NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uk_inventory_physical_counts_tenant_id_id UNIQUE (tenant_id, id),
    CONSTRAINT fk_inventory_physical_counts_tenant FOREIGN KEY (tenant_id)
        REFERENCES tenants (id) ON DELETE RESTRICT,
    CONSTRAINT fk_inventory_physical_counts_branch FOREIGN KEY (tenant_id, branch_id)
        REFERENCES branches (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_inventory_physical_counts_user FOREIGN KEY (tenant_id, user_id)
        REFERENCES users (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_inventory_physical_counts_total_items CHECK (total_items > 0),
    CONSTRAINT ck_inventory_physical_counts_diff_items CHECK (items_with_difference >= 0 AND items_with_difference <= total_items)
);

CREATE UNIQUE INDEX uq_inventory_physical_counts_tenant_client_req
    ON inventory_physical_counts (tenant_id, client_request_id)
    WHERE client_request_id IS NOT NULL;

CREATE INDEX idx_inventory_physical_counts_tenant_branch_occurred
    ON inventory_physical_counts (tenant_id, branch_id, occurred_at DESC);

CREATE TABLE inventory_physical_count_items (
    id UUID PRIMARY KEY,
    tenant_id UUID NOT NULL,
    physical_count_id UUID NOT NULL,
    branch_id UUID NOT NULL,
    product_id UUID NOT NULL,
    batch_id UUID,
    system_quantity NUMERIC(12, 3) NOT NULL,
    counted_quantity NUMERIC(12, 3) NOT NULL,
    difference_quantity NUMERIC(12, 3) NOT NULL,
    movement_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT fk_physical_count_items_count FOREIGN KEY (tenant_id, physical_count_id)
        REFERENCES inventory_physical_counts (tenant_id, id) ON DELETE CASCADE,
    CONSTRAINT fk_physical_count_items_product FOREIGN KEY (tenant_id, product_id)
        REFERENCES products (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_physical_count_items_batch FOREIGN KEY (tenant_id, branch_id, product_id, batch_id)
        REFERENCES product_batches (tenant_id, branch_id, product_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_physical_count_items_movement FOREIGN KEY (tenant_id, movement_id)
        REFERENCES inventory_movements (tenant_id, id) ON DELETE RESTRICT,
    CONSTRAINT ck_physical_count_items_counted_non_negative CHECK (counted_quantity >= 0),
    CONSTRAINT ck_physical_count_items_system_non_negative CHECK (system_quantity >= 0)
);

CREATE INDEX idx_physical_count_items_count
    ON inventory_physical_count_items (tenant_id, physical_count_id);
