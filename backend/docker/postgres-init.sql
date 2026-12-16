-- Runs once, when the Postgres volume is first created.
-- A separate database for the integration tests, which wipe it on every run.
CREATE DATABASE booking_test OWNER booking;
