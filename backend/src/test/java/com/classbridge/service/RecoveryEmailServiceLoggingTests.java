package com.classbridge.service;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.mail.MailSendException;
import org.springframework.mail.javamail.JavaMailSender;

import java.util.Properties;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

// ESOF401: checks the ERROR log written when sending a recovery e-mail fails.
// Plain unit test: no Spring context, no database, no SMTP server, no real e-mail.
class RecoveryEmailServiceLoggingTests {

    private static final String RECIPIENT = "fictional.user@example.invalid";
    private static final String CODE = "TESTCODE-424242";
    private static final String SECRET_MESSAGE = "smtp-secret-detail-xyz";

    private Logger serviceLogger;
    private ListAppender<ILoggingEvent> appender;

    @BeforeEach
    void attachAppender() {
        serviceLogger = (Logger) LoggerFactory.getLogger(RecoveryEmailService.class);
        appender = new ListAppender<>();
        appender.start();
        serviceLogger.addAppender(appender);
    }

    @AfterEach
    void detachAppender() {
        serviceLogger.detachAppender(appender);
        appender.stop();
    }

    @Test
    @SuppressWarnings("unchecked")
    void failedDeliveryReturnsFalseAndLogsErrorWithTypeOnly() {
        JavaMailSender mailSender = mock(JavaMailSender.class);
        when(mailSender.createMimeMessage()).thenReturn(new MimeMessage(Session.getInstance(new Properties())));
        doThrow(new MailSendException(SECRET_MESSAGE)).when(mailSender).send(any(MimeMessage.class));
        ObjectProvider<JavaMailSender> provider = mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(mailSender);

        RecoveryEmailService service = new RecoveryEmailService(provider, "smtp.example.invalid", "noreply@example.invalid");

        // Existing behavior is unchanged: a failure is reported as "false", not thrown.
        assertFalse(service.sendVerificationCode(RECIPIENT, CODE));

        assertEquals(1, appender.list.size());
        ILoggingEvent event = appender.list.get(0);
        assertEquals(Level.ERROR, event.getLevel());
        String message = event.getFormattedMessage();
        assertTrue(message.contains("errorType=MailSendException"));
        assertFalse(message.contains(RECIPIENT));
        assertFalse(message.contains(CODE));
        assertFalse(message.contains(SECRET_MESSAGE));
        assertEquals(null, event.getThrowableProxy());   // no stack trace, no exception message
    }
}
