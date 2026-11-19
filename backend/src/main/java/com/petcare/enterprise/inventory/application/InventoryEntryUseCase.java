package com.petcare.enterprise.inventory.application;

public interface InventoryEntryUseCase {
    InventoryEntryResult registerEntry(RegisterInventoryEntryCommand command);
}
