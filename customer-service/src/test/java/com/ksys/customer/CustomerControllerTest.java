package com.ksys.customer;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
class CustomerControllerTest {

    @Autowired
    MockMvc mvc;

    private static final String VALID = """
            {"firstName":"Asha","lastName":"Rao","dateOfBirth":"1990-04-12",
             "email":"asha@example.com","phone":"9876543210","panNumber":"ABCDE1234F",
             "address":"Bengaluru"}
            """;

    @Test
    void createsCustomerWithPendingKyc() throws Exception {
        mvc.perform(post("/api/customers").contentType(MediaType.APPLICATION_JSON).content(VALID))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(org.hamcrest.Matchers.startsWith("CUS-")))
                .andExpect(jsonPath("$.kycStatus").value("PENDING"));
    }

    @Test
    void rejectsInvalidPan() throws Exception {
        String bad = VALID.replace("ABCDE1234F", "12345");
        mvc.perform(post("/api/customers").contentType(MediaType.APPLICATION_JSON).content(bad))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("VALIDATION_FAILED"));
    }

    @Test
    void unknownCustomerReturns404() throws Exception {
        mvc.perform(get("/api/customers/CUS-0"))
                .andExpect(status().isNotFound());
    }

    @Test
    void verifyAnswersOnlyTrueOrFalse() throws Exception {
        String body = VALID.replace("ABCDE1234F", "PQRST6789Z");
        String created = mvc.perform(post("/api/customers").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String id = created.replaceAll(".*\"id\":\"(CUS-\\d+)\".*", "$1");

        mvc.perform(post("/api/customers/" + id + "/verify").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"dateOfBirth\":\"1990-04-12\",\"phone\":\"9876543210\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.verified").value(true))
                .andExpect(jsonPath("$.firstName").doesNotExist());
        mvc.perform(post("/api/customers/" + id + "/verify").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"dateOfBirth\":\"1991-01-01\",\"phone\":\"9876543210\"}"))
                .andExpect(jsonPath("$.verified").value(false));
        mvc.perform(post("/api/customers/CUS-0/verify").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"dateOfBirth\":\"1990-04-12\",\"phone\":\"9876543210\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.verified").value(false));
    }

    @Test
    void healthIsUp() throws Exception {
        mvc.perform(get("/health")).andExpect(jsonPath("$.status").value("UP"));
    }
}
