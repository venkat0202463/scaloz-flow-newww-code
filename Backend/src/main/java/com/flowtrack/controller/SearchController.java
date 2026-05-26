package com.flowtrack.controller;

import com.flowtrack.model.Project;
import com.flowtrack.model.Task;
import com.flowtrack.service.ProjectService;
import com.flowtrack.service.TaskService;
import com.flowtrack.security.UserDetailsImpl;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/search")
@CrossOrigin(origins = "*", maxAge = 3600)
public class SearchController {

    @Autowired
    private TaskService taskService;

    @Autowired
    private ProjectService projectService;

    @GetMapping
    public Map<String, Object> search(@RequestParam String query, @AuthenticationPrincipal UserDetailsImpl userDetails) {
        String role = userDetails.getAuthorities().stream().findFirst().map(a -> a.getAuthority()).orElse("USER");
        String lowerQuery = query.toLowerCase();

        // Search Projects
        List<Project> allProjects = projectService.getAllProjects(userDetails.getId(), role);
        List<Project> matchingProjects = allProjects.stream()
                .filter(p -> p.getName().toLowerCase().contains(lowerQuery) || 
                             (p.getDescription() != null && p.getDescription().toLowerCase().contains(lowerQuery)))
                .collect(Collectors.toList());

        // Search Tasks
        List<Task> allTasks = taskService.getAllTasks();
        List<Task> matchingTasks = allTasks.stream()
                .filter(t -> {
                    String taskIdStr = "FT-" + t.getId();
                    return t.getTitle().toLowerCase().contains(lowerQuery) || 
                           taskIdStr.toLowerCase().contains(lowerQuery) ||
                           (t.getDescription() != null && t.getDescription().toLowerCase().contains(lowerQuery));
                })
                .collect(Collectors.toList());

        Map<String, Object> results = new HashMap<>();
        results.put("projects", matchingProjects);
        results.put("tasks", matchingTasks);
        return results;
    }
}
