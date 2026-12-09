CREATE SEQUENCE IF NOT EXISTS customer_seq START WITH 100001;

CREATE TABLE IF NOT EXISTS customers (
    id            VARCHAR(20)  PRIMARY KEY,
    first_name    VARCHAR(100) NOT NULL,
    last_name     VARCHAR(100) NOT NULL,
    date_of_birth DATE         NOT NULL,
    email         VARCHAR(254) NOT NULL,
    phone         VARCHAR(10)  NOT NULL,
    pan_number    VARCHAR(10)  NOT NULL UNIQUE,
    address       VARCHAR(500),
    kyc_status    VARCHAR(10)  NOT NULL,
    created_at    TIMESTAMP WITH TIME ZONE NOT NULL,
    updated_at    TIMESTAMP WITH TIME ZONE NOT NULL
);
