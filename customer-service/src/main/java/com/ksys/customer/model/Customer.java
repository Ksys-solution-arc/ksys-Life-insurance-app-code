package com.ksys.customer.model;

import java.time.Instant;
import java.time.LocalDate;

public record Customer(
        String id,
        String firstName,
        String lastName,
        LocalDate dateOfBirth,
        String email,
        String phone,
        String panNumber,
        String address,
        KycStatus kycStatus,
        Instant createdAt,
        Instant updatedAt
) {
    public Customer withKycStatus(KycStatus status) {
        return new Customer(id, firstName, lastName, dateOfBirth, email, phone, panNumber,
                address, status, createdAt, Instant.now());
    }
}
