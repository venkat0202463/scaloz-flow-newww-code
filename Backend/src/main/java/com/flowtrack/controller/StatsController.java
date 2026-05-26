package com.flowtrack.controller;

import com.flowtrack.model.*;
import com.flowtrack.repository.*;
import com.flowtrack.service.ProjectService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.*;
import java.util.stream.Collectors;

@CrossOrigin(origins = "*", maxAge = 3600)
@RestController
@RequestMapping("/api/stats")
public class StatsController {

    @Autowired
    private ProjectRepository projectRepository;

    @Autowired
    private TaskRepository taskRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private ProjectService projectService;

    @Autowired
    private SprintRepository sprintRepository;

    @GetMapping("/summary")
    public Map<String, Object> getSummary(java.security.Principal principal) {
        String email = principal.getName();
        User user = userRepository.findByEmail(email).orElseThrow();
        String role = user.getRole().name();

        Map<String, Object> stats = new HashMap<>();

        // Get all projects the user is involved in (synchronized with ProjectService logic)
        List<Project> userProjects = projectService.getAllProjects(user.getId(), role);

        // Get all tasks in those projects
        List<Task> projectTasks = taskRepository.findAll().stream()
                .filter(t -> t.getProject() != null
                        && userProjects.stream().anyMatch(p -> p.getId().equals(t.getProject().getId())))
                .collect(Collectors.toList());

        // For system summary, match by user ID (same as MyTasks page's assigneeId filter)
        // This avoids email case/format mismatches that could cause tasks to be missed
        final Long currentUserId = user.getId();
        List<Task> myTasks = projectTasks.stream()
                .filter(t -> t.getAssignee() != null && t.getAssignee().getId().equals(currentUserId))
                .collect(Collectors.toList());

        long openTasks = myTasks.stream().filter(t -> !"DONE".equalsIgnoreCase(t.getStatus())).count();
        long completedTasks = myTasks.stream().filter(t -> "DONE".equalsIgnoreCase(t.getStatus())).count();
        long activeProjectsCount = userProjects.size();
        long totalEpics = projectTasks.stream().filter(t -> "EPIC".equalsIgnoreCase(t.getIssueType())).count();

        stats.put("openTasks", openTasks);
        stats.put("tasksCompleted", completedTasks);
        stats.put("activeProjects", activeProjectsCount);
        stats.put("totalEpics", totalEpics);

        // Calculate Trends
        LocalDateTime lastWeek = LocalDateTime.now().minusDays(7);
        LocalDateTime lastMonth = LocalDateTime.now().minusDays(30);

        long openTasksLastWeek = myTasks.stream()
                .filter(t -> t.getCreatedAt() != null && t.getCreatedAt().isAfter(lastWeek)
                        && !"DONE".equalsIgnoreCase(t.getStatus()))
                .count();
        long completedTasksLastWeek = myTasks.stream()
                .filter(t -> t.getUpdatedAt() != null && t.getUpdatedAt().isAfter(lastWeek)
                        && "DONE".equalsIgnoreCase(t.getStatus()))
                .count();
        long newProjectsLastMonth = userProjects.stream()
                .filter(p -> p.getCreatedAt() != null && p.getCreatedAt().isAfter(lastMonth))
                .count();

        stats.put("openTasksTrend", "+" + openTasksLastWeek + " this week");
        stats.put("tasksCompletedTrend", "+" + completedTasksLastWeek + " this week");
        stats.put("activeProjectsTrend", "+" + newProjectsLastMonth + " this month");

        long newEpicsLastMonth = projectTasks.stream()
                .filter(t -> "EPIC".equalsIgnoreCase(t.getIssueType()) && t.getCreatedAt() != null && t.getCreatedAt().isAfter(lastMonth))
                .count();
        stats.put("totalEpicsTrend", "+" + newEpicsLastMonth + " this month");

        // Active Sprint Logic
        List<Sprint> activeSprints = userProjects.stream()
                .flatMap(p -> sprintRepository.findByProjectId(p.getId()).stream())
                .filter(s -> "ACTIVE".equalsIgnoreCase(s.getStatus()))
                .sorted(Comparator.comparing(Sprint::getId).reversed())
                .collect(Collectors.toList());

        if (!activeSprints.isEmpty()) {
            Sprint s = activeSprints.get(0);
            List<Task> sprintTasks = taskRepository.findAll().stream()
                    .filter(t -> t.getSprint() != null && t.getSprint().getId().equals(s.getId()))
                    .collect(Collectors.toList());

            long sprintCompleted = sprintTasks.stream().filter(t -> "DONE".equalsIgnoreCase(t.getStatus())).count();
            int progress = sprintTasks.isEmpty() ? 0 : (int) ((sprintCompleted * 100) / sprintTasks.size());

            Map<String, Object> sprintData = new HashMap<>();
            sprintData.put("name", s.getName());
            sprintData.put("progress", progress);
            sprintData.put("projectId", s.getProject().getId());
            stats.put("activeSprint", sprintData);
        } else {
            stats.put("activeSprint", null);
        }

        long overdueCount = myTasks.stream()
                .filter(t -> t.getDueDate() != null && t.getDueDate().atStartOfDay().isBefore(LocalDateTime.now())
                        && !"DONE".equalsIgnoreCase(t.getStatus()))
                .count();
        stats.put("overdueTasks", overdueCount);

        // Count unique teammates in user's own projects (excluding the user themselves)
        long teamMembersCount = userProjects.stream()
                .flatMap(p -> p.getTeamMembers().stream())
                .map(User::getId)
                .filter(id -> !id.equals(currentUserId))
                .distinct()
                .count();
        stats.put("teamMembers", teamMembersCount);

        // RBAC & Onboarding Filtered Workload - Refactored for Accuracy
        final String currentRole = role;
        
        // 1. Identify relevant user IDs based on RBAC
        List<Long> targetUserIds = new ArrayList<>();
        if ("ADMIN".equalsIgnoreCase(currentRole)) {
            targetUserIds = userRepository.findAll().stream().map(User::getId).collect(Collectors.toList());
        } else {
            targetUserIds.add(currentUserId);
            if ("MANAGER".equalsIgnoreCase(currentRole)) {
                List<Long> onboarded = userRepository.findAll().stream()
                        .filter(u -> u.getOnboardedBy() != null && u.getOnboardedBy().equals(currentUserId))
                        .map(User::getId)
                        .collect(Collectors.toList());
                targetUserIds.addAll(onboarded);
            }
        }

        final List<Long> finalIds = targetUserIds;
        List<Map<String, Object>> workloadList = projectTasks.stream()
                .filter(t -> !"DONE".equalsIgnoreCase(t.getStatus()))
                .filter(t -> t.getAssignee() != null && finalIds.contains(t.getAssignee().getId()))
                .collect(Collectors.groupingBy(
                        t -> t.getAssignee().getName(),
                        Collectors.counting()
                ))
                .entrySet().stream()
                .map(entry -> {
                    Map<String, Object> item = new HashMap<>();
                    item.put("name", entry.getKey());
                    item.put("taskCount", entry.getValue());
                    return item;
                })
                .sorted((a, b) -> ((Long) b.get("taskCount")).compareTo((Long) a.get("taskCount")))
                .limit(10)
                .collect(Collectors.toList());

        stats.put("workloadDistribution", workloadList);
        return stats;
    }

    @GetMapping("/project/{id}")
    public Map<String, Object> getProjectStats(@PathVariable Long id, java.security.Principal principal) {
        Project project = projectRepository.findById(id).orElseThrow();
        String email = principal.getName();

        List<Task> allTasks = taskRepository.findByProjectIdOrderByOrderIndexAsc(id);

        long openTasks = allTasks.stream().filter(t -> !"DONE".equalsIgnoreCase(t.getStatus())).count();
        long completedTasks = allTasks.stream().filter(t -> "DONE".equalsIgnoreCase(t.getStatus())).count();
        long highPriorityTasks = allTasks.stream()
                .filter(t -> "HIGH".equalsIgnoreCase(t.getPriority()) && !"DONE".equalsIgnoreCase(t.getStatus()))
                .count();
        long overdueTasks = allTasks.stream()
                .filter(t -> t.getDueDate() != null && t.getDueDate().atStartOfDay().isBefore(LocalDateTime.now())
                        && !"DONE".equalsIgnoreCase(t.getStatus()))
                .count();
        long myOpenTasks = allTasks.stream().filter(t -> t.getAssignee() != null
                && t.getAssignee().getEmail().equalsIgnoreCase(email) && !"DONE".equalsIgnoreCase(t.getStatus()))
                .count();

        double completionRate = allTasks.isEmpty() ? 0 : (double) completedTasks / allTasks.size() * 100;

        List<Sprint> sprints = sprintRepository.findByProjectId(id);
        Sprint activeSprint = sprints.stream().filter(s -> "ACTIVE".equals(s.getStatus())).findFirst().orElse(null);

        Map<String, Object> stats = new HashMap<>();
        stats.put("projectName", project.getName());
        stats.put("projectKey", project.getProjectKey());
        stats.put("openTasks", openTasks);
        stats.put("completedTasks", completedTasks);
        stats.put("totalTasks", allTasks.size());
        stats.put("highPriorityTasks", highPriorityTasks);
        stats.put("overdueTasks", overdueTasks);
        stats.put("myOpenTasks", myOpenTasks);
        stats.put("completionRate", Math.round(completionRate));
        stats.put("memberCount", project.getTeamMembers() != null ? project.getTeamMembers().size() : 0);

        long totalEpics = allTasks.stream().filter(t -> "EPIC".equalsIgnoreCase(t.getIssueType())).count();
        stats.put("totalEpics", totalEpics);

        LocalDateTime lastWeek = LocalDateTime.now().minusDays(7);
        LocalDateTime lastMonth = LocalDateTime.now().minusDays(30);

        long openTasksLastWeek = allTasks.stream()
                .filter(t -> t.getCreatedAt() != null && t.getCreatedAt().isAfter(lastWeek)
                        && !"DONE".equalsIgnoreCase(t.getStatus()))
                .count();
        long completedTasksLastWeek = allTasks.stream()
                .filter(t -> t.getUpdatedAt() != null && t.getUpdatedAt().isAfter(lastWeek)
                        && "DONE".equalsIgnoreCase(t.getStatus()))
                .count();
        long newEpicsLastMonth = allTasks.stream()
                .filter(t -> "EPIC".equalsIgnoreCase(t.getIssueType()) && t.getCreatedAt() != null && t.getCreatedAt().isAfter(lastMonth))
                .count();

        stats.put("openTasksTrend", "+" + openTasksLastWeek + " this week");
        stats.put("tasksCompletedTrend", "+" + completedTasksLastWeek + " this week");
        stats.put("totalEpicsTrend", "+" + newEpicsLastMonth + " this month");

        if (activeSprint != null) {
            Map<String, Object> sMap = new HashMap<>();
            sMap.put("name", activeSprint.getName());
            sMap.put("id", activeSprint.getId());

            long sprintTasksCount = allTasks.stream()
                    .filter(t -> t.getSprint() != null && t.getSprint().getId().equals(activeSprint.getId())).count();
            long sprintDoneCount = allTasks.stream().filter(t -> t.getSprint() != null
                    && t.getSprint().getId().equals(activeSprint.getId()) && "DONE".equalsIgnoreCase(t.getStatus()))
                    .count();

            sMap.put("totalTasks", sprintTasksCount);
            sMap.put("completedTasks", sprintDoneCount);

            if (activeSprint.getEndDate() != null) {
                long daysLeft = java.time.temporal.ChronoUnit.DAYS.between(LocalDateTime.now(),
                        activeSprint.getEndDate().atStartOfDay());
                sMap.put("daysLeft", Math.max(0, daysLeft));
            }
            stats.put("activeSprint", sMap);
        } else {
            stats.put("activeSprint", null);
        }

        // RBAC & Onboarding Filtered Workload - Refactored for Accuracy
        User user = userRepository.findByEmail(email).orElseThrow();
        final Long currentUserId = user.getId();
        final String currentRole = user.getRole().name();
        
        List<Long> targetUserIds = new ArrayList<>();
        if ("ADMIN".equalsIgnoreCase(currentRole)) {
            targetUserIds = userRepository.findAll().stream().map(User::getId).collect(Collectors.toList());
        } else {
            targetUserIds.add(currentUserId);
            if ("MANAGER".equalsIgnoreCase(currentRole)) {
                List<Long> onboarded = userRepository.findAll().stream()
                        .filter(u -> u.getOnboardedBy() != null && u.getOnboardedBy().equals(currentUserId))
                        .map(User::getId)
                        .collect(Collectors.toList());
                targetUserIds.addAll(onboarded);
            }
        }

        final List<Long> finalIds = targetUserIds;
        List<Map<String, Object>> workloadList = allTasks.stream()
                .filter(t -> !"DONE".equalsIgnoreCase(t.getStatus()))
                .filter(t -> t.getAssignee() != null && finalIds.contains(t.getAssignee().getId()))
                .collect(Collectors.groupingBy(
                        t -> t.getAssignee().getName(),
                        Collectors.counting()
                ))
                .entrySet().stream()
                .map(entry -> {
                    Map<String, Object> item = new HashMap<>();
                    item.put("name", entry.getKey());
                    item.put("taskCount", entry.getValue());
                    return item;
                })
                .sorted((a, b) -> ((Long) b.get("taskCount")).compareTo((Long) a.get("taskCount")))
                .limit(10)
                .collect(Collectors.toList());

        stats.put("workloadDistribution", workloadList);
        return stats;
    }
}
