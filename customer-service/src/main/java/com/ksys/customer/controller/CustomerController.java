package com.ksys.customer.controller;

import com.ksys.customer.model.Customer;
import com.ksys.customer.model.CustomerRequest;
import com.ksys.customer.model.KycStatus;
import com.ksys.customer.service.CustomerService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Map;

@RestController
public class CustomerController {

    private final CustomerService service;

    public CustomerController(CustomerService service) {
        this.service = service;
    }

    @GetMapping("/health")
    public Map<String, String> health() {
        return Map.of("status", "UP", "service", "customer-service");
    }

    @PostMapping("/api/customers")
    @ResponseStatus(HttpStatus.CREATED)
    public Customer create(@Valid @RequestBody CustomerRequest request) {
        return service.create(request);
    }

    @GetMapping("/api/customers")
    public List<Customer> list() {
        return service.findAll();
    }

    @GetMapping("/api/customers/{id}")
    public Customer get(@PathVariable String id) {
        return service.findById(id);
    }

    @PutMapping("/api/customers/{id}")
    public Customer update(@PathVariable String id, @Valid @RequestBody CustomerRequest request) {
        return service.update(id, request);
    }

    @PatchMapping("/api/customers/{id}/kyc")
    public Customer updateKyc(@PathVariable String id, @RequestBody Map<String, KycStatus> body) {
        KycStatus status = body.get("status");
        if (status == null) {
            throw new IllegalArgumentException("status is required (PENDING, VERIFIED, REJECTED)");
        }
        return service.updateKyc(id, status);
    }

    @DeleteMapping("/api/customers/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable String id) {
        service.delete(id);
    }

    /**
     * Checks a customer's identity for online registration and password reset.
     * Answers only true or false: it never returns the customer's details, and an
     * unknown ID answers false rather than 404, so callers cannot probe which IDs exist.
     */
    @PostMapping("/api/customers/{id}/verify")
    public Map<String, Boolean> verify(@PathVariable String id, @RequestBody Map<String, String> body) {
        String dob = body.get("dateOfBirth");
        String phone = body.get("phone");
        if (dob == null || phone == null) {
            throw new IllegalArgumentException("dateOfBirth and phone are required");
        }
        LocalDate dateOfBirth;
        try {
            dateOfBirth = LocalDate.parse(dob);
        } catch (DateTimeParseException e) {
            throw new IllegalArgumentException("dateOfBirth must be YYYY-MM-DD");
        }
        return Map.of("verified", service.matches(id, dateOfBirth, phone));
    }
}
