package com.ksys.customer.service;

import com.ksys.customer.model.Customer;
import com.ksys.customer.model.CustomerRequest;
import com.ksys.customer.model.KycStatus;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.NoSuchElementException;

/** Customers live in customer_db (PostgreSQL in Docker, H2 in tests). */
@Service
public class CustomerService {

    private static final String PAN_TAKEN = "A customer with this PAN already exists";

    private static final RowMapper<Customer> ROW = (rs, i) -> new Customer(
            rs.getString("id"),
            rs.getString("first_name"),
            rs.getString("last_name"),
            rs.getObject("date_of_birth", LocalDate.class),
            rs.getString("email"),
            rs.getString("phone"),
            rs.getString("pan_number"),
            rs.getString("address"),
            KycStatus.valueOf(rs.getString("kyc_status")),
            rs.getTimestamp("created_at").toInstant(),
            rs.getTimestamp("updated_at").toInstant());

    private final JdbcTemplate jdbc;

    public CustomerService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional
    public Customer create(CustomerRequest req) {
        Integer taken = jdbc.queryForObject(
                "SELECT COUNT(*) FROM customers WHERE pan_number = ?", Integer.class, req.panNumber());
        if (taken != null && taken > 0) {
            throw new IllegalStateException(PAN_TAKEN);
        }
        Long n = jdbc.queryForObject("SELECT nextval('customer_seq')", Long.class);
        String id = "CUS-" + n;
        Instant now = Instant.now();
        try {
            jdbc.update("""
                    INSERT INTO customers (id, first_name, last_name, date_of_birth, email, phone,
                                           pan_number, address, kyc_status, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    id, req.firstName(), req.lastName(), req.dateOfBirth(), req.email(), req.phone(),
                    req.panNumber(), req.address(), KycStatus.PENDING.name(),
                    Timestamp.from(now), Timestamp.from(now));
        } catch (DuplicateKeyException e) {
            throw new IllegalStateException(PAN_TAKEN);   // lost a race with another request
        }
        return findById(id);
    }

    public List<Customer> findAll() {
        return jdbc.query("SELECT * FROM customers ORDER BY created_at", ROW);
    }

    public Customer findById(String id) {
        List<Customer> found = jdbc.query("SELECT * FROM customers WHERE id = ?", ROW, id);
        if (found.isEmpty()) {
            throw new NoSuchElementException("Customer " + id + " not found");
        }
        return found.get(0);
    }

    public Customer update(String id, CustomerRequest req) {
        int rows;
        try {
            rows = jdbc.update("""
                    UPDATE customers SET first_name = ?, last_name = ?, date_of_birth = ?, email = ?,
                           phone = ?, pan_number = ?, address = ?, updated_at = ?
                    WHERE id = ?""",
                    req.firstName(), req.lastName(), req.dateOfBirth(), req.email(), req.phone(),
                    req.panNumber(), req.address(), Timestamp.from(Instant.now()), id);
        } catch (DuplicateKeyException e) {
            throw new IllegalStateException(PAN_TAKEN);
        }
        if (rows == 0) {
            throw new NoSuchElementException("Customer " + id + " not found");
        }
        return findById(id);
    }

    public Customer updateKyc(String id, KycStatus status) {
        int rows = jdbc.update("UPDATE customers SET kyc_status = ?, updated_at = ? WHERE id = ?",
                status.name(), Timestamp.from(Instant.now()), id);
        if (rows == 0) {
            throw new NoSuchElementException("Customer " + id + " not found");
        }
        return findById(id);
    }

    /** True when a customer with this ID has exactly this date of birth and mobile number. */
    public boolean matches(String id, LocalDate dateOfBirth, String phone) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM customers WHERE id = ? AND date_of_birth = ? AND phone = ?",
                Integer.class, id, dateOfBirth, phone);
        return n != null && n > 0;
    }

    public void delete(String id) {
        if (jdbc.update("DELETE FROM customers WHERE id = ?", id) == 0) {
            throw new NoSuchElementException("Customer " + id + " not found");
        }
    }
}
