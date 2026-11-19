package com.petcare.enterprise.inventory.infrastructure.scheduling;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

@Configuration
@EnableScheduling
@ConditionalOnProperty(name = "petcare.inventory.scheduling.enabled", matchIfMissing = true)
public class InventorySchedulingConfiguration {
}
