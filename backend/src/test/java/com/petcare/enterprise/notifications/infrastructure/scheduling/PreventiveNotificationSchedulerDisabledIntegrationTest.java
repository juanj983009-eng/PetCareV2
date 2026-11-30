package com.petcare.enterprise.notifications.infrastructure.scheduling;

import static org.assertj.core.api.Assertions.assertThat;

import com.petcare.enterprise.test.PostgreSqlIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;

@SpringBootTest
class PreventiveNotificationSchedulerDisabledIntegrationTest extends PostgreSqlIntegrationTest {

    @Autowired
    private ApplicationContext context;

    @Test
    void schedulerIsDisabledByDefault() {
        assertThat(context.getBeansOfType(PreventiveNotificationScheduler.class)).isEmpty();
    }
}
