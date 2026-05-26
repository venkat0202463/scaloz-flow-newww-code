package com.flowtrack.repository;

import com.flowtrack.model.User;
import org.springframework.data.jpa.repository.JpaRepository;
import java.util.Optional;

public interface UserRepository extends JpaRepository<User, Long> {
    Optional<User> findByEmailIgnoreCase(String email);
    Optional<User> findByEmail(String email);
    Optional<User> findByEmpId(String empId);
    Optional<User> findByEmailOrEmpId(String email, String empId);
    Optional<User> findByResetToken(String resetToken);
    Boolean existsByEmail(String email);
    Boolean existsByEmpId(String empId);
}
