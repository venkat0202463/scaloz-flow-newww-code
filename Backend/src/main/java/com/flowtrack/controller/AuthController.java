
package com.flowtrack.controller;

import com.flowtrack.dto.JwtResponse;
import com.flowtrack.dto.LoginRequest;
import com.flowtrack.dto.SignupRequest;
import com.flowtrack.model.Role;
import com.flowtrack.model.User;
import com.flowtrack.repository.UserRepository;
import com.flowtrack.security.JwtUtils;
import com.flowtrack.security.LoginAttemptService;
import com.flowtrack.security.UserDetailsImpl;
import com.flowtrack.repository.ProjectRepository;
import com.flowtrack.repository.TaskRepository;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.web.bind.annotation.*;
import java.time.LocalDateTime;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;

@CrossOrigin(origins = "*", maxAge = 3600)
@RestController
@RequestMapping("/api/auth")
public class AuthController {
    @Autowired
    AuthenticationManager authenticationManager;

    @Autowired
    UserRepository userRepository;

    @Autowired
    ProjectRepository projectRepository;

    @Autowired
    TaskRepository taskRepository;

    @Autowired
    PasswordEncoder encoder;

    @Autowired
    org.springframework.mail.javamail.JavaMailSender mailSender;

    @Autowired
    JwtUtils jwtUtils;

    @Autowired
    LoginAttemptService loginAttemptService;

    @Autowired
    com.flowtrack.repository.NotificationRepository notificationRepository;

    @Autowired
    jakarta.servlet.http.HttpServletRequest request;

    @Autowired
    com.flowtrack.repository.LoginLogRepository loginLogRepository;

    @org.springframework.beans.factory.annotation.Value("${flowtrack.frontend.url}")
    private String frontendUrl;

    @org.springframework.beans.factory.annotation.Value("${spring.mail.username}")
    private String fromEmail;

    private static final int MAX_FAILED_ATTEMPTS = 3;
    private static final int LOCKOUT_DURATION_MINUTES = 15;
    private static final String PASSWORD_PATTERN = "^(?=.*[0-9])(?=.*[a-z])(?=.*[A-Z])(?=.*[@#$%^&+=!])(?=\\S+$).{8,}$";
    private static final java.util.Set<String> COMMON_PASSWORDS = java.util.Set.of(
        "password123", "12345678", "qwertyuiop", "password", "welcome123", "123456789", "flowtrack", "flowtrack123"
    );

    private boolean isCommonPassword(String password) {
        if (password == null) return false;
        String lower = password.toLowerCase();
        return COMMON_PASSWORDS.contains(lower);
    }

    private String generateRandomPassword() {
        String chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*";
        java.util.Random rnd = new java.util.Random();
        StringBuilder sb = new StringBuilder(10);
        for (int i = 0; i < 10; i++)
            sb.append(chars.charAt(rnd.nextInt(chars.length())));
        return sb.toString();
    }

    private void sendEmail(String to, String subject, String text) {
        if (mailSender == null)
            return;
        new Thread(() -> {
            try {
                org.springframework.mail.SimpleMailMessage msg = new org.springframework.mail.SimpleMailMessage();
                msg.setFrom(fromEmail);
                msg.setTo(to);
                msg.setSubject(subject);
                msg.setText(text);
                mailSender.send(msg);
            } catch (Exception e) {
                System.err.println("Failed to send email: " + e.getMessage());
            }
        }).start();
    }

    private boolean isPasswordReused(User user, String newPassword) {
        for (String oldHash : user.getPasswordHistory()) {
            if (encoder.matches(newPassword, oldHash)) {
                return true;
            }
        }
        return false;
    }

    private void updatePasswordHistory(User user, String newPasswordHash) {
        java.util.List<String> history = user.getPasswordHistory();
        history.add(newPasswordHash);
        if (history.size() > 5) {
            history.remove(0); // keep last 5
        }
        user.setPasswordHistory(history);
        user.setPasswordLastChangedDate(LocalDateTime.now());
    }

    private String getClientIP() {
        String xfHeader = request.getHeader("X-Forwarded-For");
        if (xfHeader == null)
            return request.getRemoteAddr();
        return xfHeader.split(",")[0];
    }

    @PostMapping("/login")
    public ResponseEntity<?> authenticateUser(@RequestBody LoginRequest loginRequest) {
        String ip = getClientIP();
        if (loginAttemptService.isBlocked(ip)) {
            return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                    .body(Map.of("message", "Too many login attempts. Please try again after 15 minutes."));
        }

        Optional<User> userOpt = userRepository.findByEmailOrEmpId(loginRequest.getIdentifier(),
                loginRequest.getIdentifier());

        if (userOpt.isPresent()) {
            User user = userOpt.get();
            if (user.getLockoutExpiry() != null && user.getLockoutExpiry().isAfter(LocalDateTime.now())) {
                return ResponseEntity.status(HttpStatus.LOCKED)
                        .body(Map.of("message", "Invalid email or password"));
            }
            if (user.getPasswordLastChangedDate() != null
                    && user.getPasswordLastChangedDate().isBefore(LocalDateTime.now().minusDays(90))) {
                user.setPasswordResetRequired(true);
            }
        }

        try {
            Authentication authentication = authenticationManager.authenticate(
                    new UsernamePasswordAuthenticationToken(loginRequest.getIdentifier(), loginRequest.getPassword()));

            SecurityContextHolder.getContext().setAuthentication(authentication);
            UserDetailsImpl userDetails = (UserDetailsImpl) authentication.getPrincipal();
            ResponseCookie jwtCookie = jwtUtils.generateJwtCookie(userDetails);

            // Reset failed attempts on success
            loginAttemptService.loginSucceeded(ip);
            User user = userOpt.get();
            user.setFailedLoginAttempts(0);
            user.setLockoutExpiry(null);
            userRepository.save(user);

            String userAgent = request.getHeader("User-Agent");
            boolean isNewDevice = user.getLastUserAgent() != null && !user.getLastUserAgent().equals(userAgent);

            if (isNewDevice) {
                sendEmail(user.getEmail(), "FlowTrack: Security Alert - New Device Detected",
                        "A new login was detected on your FlowTrack account from a new device/browser.\n\n" +
                                "Device: " + userAgent + "\n" +
                                "IP Address: " + ip + "\n\n" +
                                "If this wasn't you, please reset your password immediately.");
            }

            user.setLastLoginIp(ip);
            user.setLastUserAgent(userAgent);
            userRepository.save(user);

            // Log successful login
            loginLogRepository
                    .save(new com.flowtrack.model.LoginLog(user.getId(), user.getEmail(), ip, userAgent, true, null));

            return ResponseEntity.ok()
                    .header(HttpHeaders.SET_COOKIE, jwtCookie.toString())
                    .body(new JwtResponse(jwtCookie.getValue(),
                            userDetails.getId(),
                            userDetails.getName(),
                            userDetails.getEmail(),
                            userDetails.getRole(),
                            user.isPasswordResetRequired(),
                            user.getDepartment(),
                            user.getCreatedAt()));
        } catch (BadCredentialsException e) {
            loginAttemptService.loginFailed(ip);
            if (userOpt.isPresent()) {
                User user = userOpt.get();
                int attempts = user.getFailedLoginAttempts() + 1;
                user.setFailedLoginAttempts(attempts);

                if (attempts >= MAX_FAILED_ATTEMPTS) {
                    user.setLockoutExpiry(LocalDateTime.now().plusMinutes(LOCKOUT_DURATION_MINUTES));
                    userRepository.save(user);
                    sendEmail(user.getEmail(), "FlowTrack: Account Locked",
                            "Your account has been locked due to 3 failed login attempts. It will automatically unlock in 15 minutes.");
                    return ResponseEntity.status(HttpStatus.LOCKED)
                            .body(Map.of("message", "Invalid email or password"));
                }
                userRepository.save(user);
                // Log failed login
                loginLogRepository.save(new com.flowtrack.model.LoginLog(user.getId(), user.getEmail(), ip,
                        request.getHeader("User-Agent"), false, "Invalid Credentials"));
            } else {
                // Log failed login for non-existent user
                loginLogRepository.save(new com.flowtrack.model.LoginLog(null, loginRequest.getIdentifier(), ip,
                        request.getHeader("User-Agent"), false, "User Not Found"));
            }
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                    .body(Map.of("message", "Invalid email or password"));
        } catch (Exception e) {
            System.err.println("CRITICAL: Authentication system error: " + e.getMessage());
            e.printStackTrace();
            loginAttemptService.loginFailed(ip);
            return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                    .body(Map.of("message", "An internal error occurred. Please check system logs."));
        }
    }

    @PostMapping("/logout")
    public ResponseEntity<?> logoutUser() {
        String token = jwtUtils.getJwtFromCookies(request);
        jwtUtils.blacklistToken(token);
        ResponseCookie cookie = jwtUtils.getCleanJwtCookie();
        return ResponseEntity.ok()
                .header(HttpHeaders.SET_COOKIE, cookie.toString())
                .body(Map.of("message", "You've been signed out!"));
    }

    @GetMapping("/test-mapping")
    public ResponseEntity<?> testMapping() {
        return ResponseEntity.ok(Map.of("status", "working", "timestamp", LocalDateTime.now()));
    }

    @GetMapping("/system-stats")
    public ResponseEntity<?> getSystemStats() {
        long users = userRepository.count();
        long projects = projectRepository.count();
        long deliveredTasks = 0; // Simplified for migration

        return ResponseEntity.ok(Map.of(
                "members", users,
                "projects", projects,
                "deliveredTasks", deliveredTasks));
    }

    @PostMapping("/onboard")
    @org.springframework.security.access.prepost.PreAuthorize("hasAnyRole('MANAGER', 'ADMIN')")
    public ResponseEntity<?> onboardUser(@RequestBody SignupRequest signupRequest) {
        if (userRepository.existsByEmail(signupRequest.getEmail())) {
            return ResponseEntity.badRequest().body(Map.of("message", "Collaborator already exists with this email."));
        }
        if (userRepository.existsByEmpId(signupRequest.getEmpId())) {
            return ResponseEntity.badRequest()
                    .body(Map.of("message", "Collaborator already exists with this Employee ID."));
        }

        String tempPassword = generateRandomPassword();
        User user = new User();
        user.setName(signupRequest.getName());
        user.setEmail(signupRequest.getEmail());
        user.setEmpId(signupRequest.getEmpId());
        user.setRole(Role.valueOf(signupRequest.getRole()));
        user.setPassword(encoder.encode(tempPassword));
        user.setPasswordResetRequired(true);

        String currentEmail = SecurityContextHolder.getContext().getAuthentication().getName();
        userRepository.findByEmail(currentEmail).ifPresent(manager -> user.setOnboardedBy(manager.getId()));

        userRepository.save(user);

        // Create notification for the new user
        try {
            com.flowtrack.model.Notification welcomeNotif = new com.flowtrack.model.Notification(
                    user.getId(),
                    "SYSTEM ACCESS",
                    "Welcome to FlowTrack! Your account is active. Please reset your password to proceed.",
                    "info");
            notificationRepository.save(welcomeNotif);
        } catch (Exception e) {
            System.err.println("Failed to create welcome notification: " + e.getMessage());
        }

        // Refined Onboarding Sequence with FlowTrack Branding
        new Thread(() -> {
            try {
                jakarta.mail.internet.MimeMessage mimeMessage = mailSender.createMimeMessage();
                org.springframework.mail.javamail.MimeMessageHelper helper = new org.springframework.mail.javamail.MimeMessageHelper(
                        mimeMessage, "utf-8");

                String htmlMsg = " <div style='font-family: \"Segoe UI\", Tahoma, Geneva, Verdana, sans-serif; line-height: 1.6; color: #172B4D; max-width: 600px; border: 2px solid #0052CC; border-radius: 16px; padding: 32px; margin: 20px auto; shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);'>"
                        + "<h2 style='color: #0052CC; margin-top: 0;'>Welcome to FlowTrack!</h2>"
                        + "<p>Dear <strong>" + user.getName() + "</strong>,</p>"
                        + "<p>Congratulations and welcome to <strong>FlowTrack</strong>! We're excited to have you onboard.</p>"
                        + "<p>Your onboarding process has been successfully completed. Below are your credentials to access the <strong>FlowTrack Project Management Portal</strong>:</p>"
                        + "<div style='background: #F4F5F7; padding: 24px; border-left: 4px solid #0052CC; border-radius: 8px; margin: 24px 0;'>"
                        + "<p style='margin: 8px 0; font-size: 14px;'><strong>Email:</strong> <span style='color: #0052CC;'>"
                        + user.getEmail() + "</span></p>"
                        + "<p style='margin: 8px 0; font-size: 14px;'><strong>Employee ID:</strong> <span style='color: #0052CC;'>"
                        + user.getEmpId() + "</span></p>"
                        + "<p style='margin: 8px 0; font-size: 14px;'><strong>Portal Link:</strong> <a href='"
                        + frontendUrl + "' style='color: #0052CC; text-decoration: none; font-weight: bold;'>"
                        + frontendUrl + "</a></p>"
                        + "<p style='margin: 8px 0; font-size: 14px;'><strong>Temporary Password:</strong> <code style='background: #EBECF0; padding: 4px 8px; border-radius: 4px; color: #BF2600; font-weight: bold;'>"
                        + tempPassword + "</code></p>"
                        + "</div>"
                        + "<p style='font-weight: bold; margin-bottom: 12px;'>👉 Next Steps:</p>"
                        + "<ol style='padding-left: 20px;'>"
                        + "<li style='margin-bottom: 8px;'>Log in to the portal using the credentials above.</li>"
                        + "<li style='margin-bottom: 8px;'>You'll be prompted to change your password for security purposes.</li>"
                        + "<li style='margin: 8px;'>Complete your remaining profile details and start managing your tasks, projects, and workflows efficiently.</li>"
                        + "</ol>"
                        + "<p style='margin-top: 24px; border-top: 1px solid #DFE1E6; pt: 16px; font-size: 13px; color: #5E6C84;'>"
                        + "If you face any login issues, please contact us at <a href='mailto:admin@xevyte.com' style='color: #0052CC;'>admin@xevyte.com</a>."
                        + "</p>"
                        + "<p style='margin-top: 16px; font-weight: bold;'>"
                        + "Best regards,<br>"
                        + "<span style='color: #0052CC;'>FlowTrack Team</span>"
                        + "</p>"
                        + "</div>";

                helper.setText(htmlMsg, true);
                helper.setTo(user.getEmail());
                helper.setSubject("FlowTrack: Your Onboarding Credentials");
                helper.setFrom(fromEmail);

                mailSender.send(mimeMessage);
            } catch (Exception e) {
                System.err.println("Onboarding email failure: " + e.getMessage());
            }
        }).start();

        return ResponseEntity.ok(Map.of("message", "Collaborator onboarded and credentials transmitted."));
    }

    @GetMapping("/users")
    @org.springframework.security.access.prepost.PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> getAllUsers() {
        return ResponseEntity.ok(userRepository.findAll());
    }

    @DeleteMapping("/users/{id}")
    @org.springframework.security.access.prepost.PreAuthorize("hasRole('MANAGER')")
    public ResponseEntity<?> deleteUser(@PathVariable Long id) {
        String currentEmail = SecurityContextHolder.getContext().getAuthentication().getName();
        System.out.println("DELETION ATTEMPT BY: " + currentEmail + " ON USER ID: " + id);
        Optional<User> currentUserOpt = userRepository.findByEmail(currentEmail);
        Optional<User> targetUserOpt = userRepository.findById(id);

        if (targetUserOpt.isEmpty() || currentUserOpt.isEmpty()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("message", "User context error."));
        }

        User currentUser = currentUserOpt.get();
        User targetUser = targetUserOpt.get();

        // 1. Cannot delete yourself
        if (currentUser.getId().equals(targetUser.getId())) {
            return ResponseEntity.badRequest().body(Map.of("message", "You cannot delete your own account."));
        }

        // 2. Primary Admin Protection (EMP-001)
        if ("EMP-001".equals(targetUser.getEmpId())) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN)
                    .body(Map.of("message", "The primary system account cannot be removed."));
        }

        // 3. Ownership Check: Only the onboarding manager or EMP-001 can delete
        boolean isRoot = "EMP-001".equals(currentUser.getEmpId());
        boolean isOnboarder = currentUser.getId().equals(targetUser.getOnboardedBy());

        if (!isRoot && !isOnboarder) {
            return ResponseEntity.status(HttpStatus.FORBIDDEN).body(Map.of("message",
                    "You do not have access to delete this user as you are not their primary manager."));
        }

        // Pre-deletion cleanup: unassign tasks assigned to this user
        taskRepository.findByAssigneeId(id).forEach(task -> {
            task.setAssignee(null);
            taskRepository.save(task);
        });

        // Remove user from all project team memberships
        projectRepository.findAll().forEach(project -> {
            if (project.getTeamMembers() != null && project.getTeamMembers().removeIf(m -> m.getId().equals(id))) {
                projectRepository.save(project);
            }
        });

        userRepository.deleteById(id);
        return ResponseEntity.ok(Map.of("message", "User removed successfully."));
    }

    @PutMapping("/profile-update")
    @org.springframework.security.access.prepost.PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> profileUpdate(@RequestBody Map<String, Object> requestData) {
        String email = SecurityContextHolder.getContext().getAuthentication().getName();
        Optional<User> userOpt = userRepository.findByEmail(email);

        if (userOpt.isPresent()) {
            User user = userOpt.get();
            if (requestData.containsKey("name"))
                user.setName((String) requestData.get("name"));
            if (requestData.containsKey("department"))
                user.setDepartment((String) requestData.get("department"));
            if (requestData.containsKey("role")) {
                try {
                    user.setRole(com.flowtrack.model.Role.valueOf((String) requestData.get("role")));
                } catch (Exception e) {
                }
            }
            if (requestData.containsKey("password")) {
                String newPass = (String) requestData.get("password");
                if (isCommonPassword(newPass)) {
                    return ResponseEntity.badRequest()
                            .body(Map.of("message", "This password is too common and easily guessed. Please choose a more secure password."));
                }
                if (isPasswordReused(user, newPass)) {
                    return ResponseEntity.badRequest()
                            .body(Map.of("message", "You cannot reuse your last 5 passwords."));
                }
                String encoded = encoder.encode(newPass);
                user.setPassword(encoded);
                updatePasswordHistory(user, encoded);
                sendEmail(user.getEmail(), "FlowTrack: Password Changed", "Your password was successfully changed.");
            }
            if (requestData.containsKey("passwordResetRequired")) {
                Object val = requestData.get("passwordResetRequired");
                if (val instanceof Boolean) {
                    user.setPasswordResetRequired((Boolean) val);
                } else {
                    user.setPasswordResetRequired(Boolean.parseBoolean(val.toString()));
                }
            }
            userRepository.save(user);
            return ResponseEntity.ok(Map.of(
                    "message", "Profile updated successfully.",
                    "name", user.getName(),
                    "department", user.getDepartment(),
                    "role", user.getRole().name()));
        }
        return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("message", "User not found."));
    }

    @PostMapping("/reset-password")
    public ResponseEntity<?> resetPassword(@RequestBody Map<String, String> requestData) {
        String token = requestData.get("token");
        String newPassword = requestData.get("newPassword");

        if (token == null || newPassword == null) {
            return ResponseEntity.badRequest().body(Map.of("message", "Token and new password are required."));
        }

        if (isCommonPassword(newPassword)) {
            return ResponseEntity.badRequest().body(Map.of("message", "This password is too common. Please choose a more unique one."));
        }

        if (!Pattern.matches(PASSWORD_PATTERN, newPassword)) {
            return ResponseEntity.badRequest().body(Map.of("message",
                    "Password must be at least 8 characters long and include uppercase, lowercase, number, and special character."));
        }

        Optional<User> userOpt = userRepository.findByResetToken(token);
        if (userOpt.isPresent()) {
            User user = userOpt.get();
            if (user.getResetTokenExpiry().isBefore(LocalDateTime.now())) {
                return ResponseEntity.status(HttpStatus.GONE).body(Map.of("message", "Reset token has expired."));
            }

            if (isPasswordReused(user, newPassword)) {
                return ResponseEntity.badRequest().body(Map.of("message", "You cannot reuse your last 5 passwords."));
            }

            String encoded = encoder.encode(newPassword);
            user.setPassword(encoded);
            updatePasswordHistory(user, encoded);
            user.setPasswordResetRequired(false);
            user.setResetToken(null);
            user.setResetTokenExpiry(null);
            userRepository.save(user);
            sendEmail(user.getEmail(), "FlowTrack: Password Changed", "Your password was successfully changed.");
            return ResponseEntity.ok(Map.of("message", "Password has been reset successfully."));
        }

        return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("message", "Invalid reset token."));
    }

    @PostMapping("/forgot-password")
    public ResponseEntity<?> forgotPassword(@RequestBody Map<String, String> requestData) {
        String email = requestData.get("email");
        if (email == null || email.isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("message", "Email is required."));
        }

        Optional<User> userOpt = userRepository.findByEmail(email);
        if (userOpt.isPresent()) {
            User user = userOpt.get();
            String token = UUID.randomUUID().toString();
            user.setResetToken(token);
            user.setResetTokenExpiry(LocalDateTime.now().plusHours(1));
            userRepository.save(user);

            new Thread(() -> {
                try {
                    jakarta.mail.internet.MimeMessage mimeMessage = mailSender.createMimeMessage();
                    org.springframework.mail.javamail.MimeMessageHelper helper = new org.springframework.mail.javamail.MimeMessageHelper(
                            mimeMessage, "utf-8");

                    String resetUrl = frontendUrl + "/reset-password?token=" + token;

                    String htmlMsg = "<div style='font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e1e4e8; border-radius: 10px;'>"
                            +
                            "<h2 style='color: #2b64f3;'>Password Reset Request</h2>" +
                            "<p>Hello " + user.getName() + ",</p>" +
                            "<p>We received a request to reset your FlowTrack password. Click the button below to proceed:</p>"
                            +
                            "<div style='text-align: center; margin: 30px 0;'>" +
                            "<a href='" + resetUrl
                            + "' style='background-color: #2b64f3; color: white; padding: 12px 24px; text-decoration: none; border-radius: 5px; font-weight: bold;'>Reset Password</a>"
                            +
                            "</div>" +
                            "<p>Or copy and paste this link into your browser:</p>" +
                            "<p style='word-break: break-all; color: #2b64f3;'>" + resetUrl + "</p>" +
                            "<p>This link will expire in 1 hour.</p>" +
                            "<p>If you did not request a password reset, please ignore this email.</p>" +
                            "<hr style='border: 0; border-top: 1px solid #eee; margin: 20px 0;'>" +
                            "<p style='font-size: 12px; color: #666;'>FlowTrack Security Team</p>" +
                            "</div>";

                    helper.setText(htmlMsg, true);
                    helper.setTo(email);
                    helper.setSubject("FlowTrack: Password Reset Request");
                    helper.setFrom(fromEmail);

                    mailSender.send(mimeMessage);
                } catch (Exception e) {
                    System.err.println("SMTP error during password reset: " + e.getMessage());
                }
            }).start();
        }

        // Guidelines suggest returning success even if email doesn't exist for security
        return ResponseEntity.ok(
                Map.of("message", "If an account with that email exists, a reset link has been sent."));
    }
}
