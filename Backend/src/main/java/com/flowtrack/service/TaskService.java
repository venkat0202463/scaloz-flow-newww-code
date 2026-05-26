package com.flowtrack.service;

import com.flowtrack.model.Task;
import com.flowtrack.model.User;
import com.flowtrack.model.Project;
import com.flowtrack.model.Sprint;
import com.flowtrack.repository.TaskRepository;
import com.flowtrack.repository.UserRepository;
import com.flowtrack.repository.ProjectRepository;
import com.flowtrack.repository.SprintRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import java.util.List;

@Service
@org.springframework.transaction.annotation.Transactional
public class TaskService {
    @Autowired
    private TaskRepository taskRepository;

    @Autowired
    private ProjectRepository projectRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private SprintRepository sprintRepository;

    @Autowired
    private NotificationService notificationService;

    @Autowired
    private ActivityLogService activityLogService;

    @Autowired
    private TaskHistoryService taskHistoryService;

    public List<Task> getAllTasks() {
        return taskRepository.findAll();
    }

    public List<Task> getTasksByProjectId(Long projectId) {
        return taskRepository.findByProjectIdOrderByOrderIndexAsc(projectId);
    }

    public Task createTask(Task task, Long projectId, Long assigneeId, Long sprintId) {
        return createTask(task, projectId, assigneeId, sprintId, null, null);
    }

    public Task createTask(Task task, Long projectId, Long assigneeId, Long sprintId, Long parentId) {
        return createTask(task, projectId, assigneeId, sprintId, parentId, null);
    }

    public Task createTask(Task task, Long projectId, Long assigneeId, Long sprintId, Long parentId, Long coAssigneeId) {
        Project project = projectRepository.findById(projectId).orElseThrow();
        task.setProject(project);

        if (assigneeId != null) {
            User assignee = userRepository.findById(assigneeId).orElse(null);
            task.setAssignee(assignee);
        }

        if (coAssigneeId != null) {
            User coAssignee = userRepository.findById(coAssigneeId).orElse(null);
            task.setCoAssignee(coAssignee);
        }

        if (parentId != null) {
            Task parent = taskRepository.findById(parentId).orElse(null);
            task.setParentTask(parent);
        }

        // Project Type Logic
        boolean isScrum = "SCRUM".equalsIgnoreCase(project.getProjectType());

        // Task location logic (Sprint vs Backlog vs Board)
        if (sprintId != null) {
            Sprint sprint = sprintRepository.findById(sprintId).orElse(null);
            if (sprint != null) {
                task.setSprint(sprint);
                task.setEnvironment("SPRINT");
                if (task.getStatus() == null || "Backlog".equalsIgnoreCase(task.getStatus())
                        || "TODO".equalsIgnoreCase(task.getStatus())) {
                    task.setStatus("To Do");
                }
            }
        } else if (isScrum) {
            // Scrum without sprint -> Backlog
            if (task.getEnvironment() == null) {
                task.setEnvironment("BACKLOG");
            }
            if (task.getStatus() == null) {
                task.setStatus("Backlog");
            }
        } else {
            // Kanban or other -> Board
            task.setEnvironment("BOARD");
            if (task.getStatus() == null || "Backlog".equalsIgnoreCase(task.getStatus())) {
                task.setStatus("To Do");
            }
            task.setSprint(null);
        }

        if (task.getColumnId() == null) {
            task.setColumnId(1L);
        }

        Task saved = taskRepository.saveAndFlush(task);

        // Log task lifecycle creation and initial assignments
        taskHistoryService.log(saved.getId(), "CREATED", null, saved.getStatus());
        if (saved.getAssignee() != null) {
            String assName = saved.getAssignee().getName() != null ? saved.getAssignee().getName() : "Unassigned";
            taskHistoryService.log(saved.getId(), "ASSIGNEE_CHANGE", "Unassigned", assName);
        }
        if (saved.getCoAssignee() != null) {
            String coAssName = saved.getCoAssignee().getName() != null ? saved.getCoAssignee().getName() : "No Partner";
            taskHistoryService.log(saved.getId(), "CO_ASSIGNEE_CHANGE", "No Partner", coAssName);
        }

        activityLogService.log(
                projectId,
                saved.getAssignee() != null ? saved.getAssignee().getId() : null,
                "TASK_CREATED",
                "TASK",
                saved.getId(),
                project.getProjectKey() != null ? project.getProjectKey() + "-" + saved.getId()
                        : "TASK-" + saved.getId(),
                null,
                saved.getStatus(),
                "Task created: " + saved.getTitle());

        // Notify Project Lead/Manager
        if (project.getCreatedBy() != null) {
            notificationService.createNotification(project.getCreatedBy().getId(),
                    "New ticket created in Project " + project.getName() + ": " + saved.getTitle(), "TASK_CREATE");
        }

        // Notify Assignee
        if (saved.getAssignee() != null) {
            notificationService.createNotification(saved.getAssignee().getId(),
                    "You were assigned a ticket: " + saved.getTitle(), "TASK_ASSIGN");
        }

        // Notify Co-Assignee
        if (saved.getCoAssignee() != null) {
            notificationService.createNotification(saved.getCoAssignee().getId(),
                    "You were assigned as co-assignee on a ticket: " + saved.getTitle(), "TASK_ASSIGN");
        }

        // Sync parent epic if it exists
        if (saved.getParentTask() != null) {
            taskRepository.flush();
            syncEpicStatus(saved.getParentTask().getId());
        }

        return saved;
    }

    public Task updateTask(Long id, Task taskDetails, Long assigneeId, Long sprintId) {
        return updateTask(id, taskDetails, assigneeId, sprintId, null, null);
    }

    public Task updateTask(Long id, Task taskDetails, Long assigneeId, Long sprintId, Long parentId) {
        return updateTask(id, taskDetails, assigneeId, sprintId, parentId, null);
    }

    public Task updateTask(Long id, Task taskDetails, Long assigneeId, Long sprintId, Long parentId, Long coAssigneeId) {
        Task task = taskRepository.findById(id).orElseThrow();

        // Capture old values for notification triggers
        User oldAssignee = task.getAssignee();
        User oldCoAssignee = task.getCoAssignee();
        String oldStatus = task.getStatus();
        String oldPriority = task.getPriority();

        if (taskDetails.getTitle() != null)
            task.setTitle(taskDetails.getTitle());
        if (taskDetails.getDescription() != null)
            task.setDescription(taskDetails.getDescription());
        if (taskDetails.getColumnId() != null) {
            task.setColumnId(taskDetails.getColumnId());
        }
        task.setDueDate(taskDetails.getDueDate());
        if (taskDetails.getOrderIndex() != null)
            task.setOrderIndex(taskDetails.getOrderIndex());

        if (taskDetails.getStatus() != null) {
            task.setStatus(taskDetails.getStatus());
        }

        if (taskDetails.getPriority() != null)
            task.setPriority(taskDetails.getPriority());
        if (taskDetails.getTags() != null)
            task.setTags(taskDetails.getTags());
        if (taskDetails.getAttachments() != null)
            task.setAttachments(taskDetails.getAttachments());
        if (taskDetails.getStoryPoints() != null)
            task.setStoryPoints(taskDetails.getStoryPoints());
        if (taskDetails.getIssueType() != null)
            task.setIssueType(taskDetails.getIssueType());
        if (taskDetails.getEpicColor() != null)
            task.setEpicColor(taskDetails.getEpicColor());

        if (assigneeId != null) {
            User assignee = userRepository.findById(assigneeId).orElse(null);
            task.setAssignee(assignee);

            // Notify if newly assigned
            if (assignee != null && (oldAssignee == null || !oldAssignee.getId().equals(assignee.getId()))) {
                notificationService.createNotification(assignee.getId(),
                        "You were assigned a ticket: " + task.getTitle(), "TASK_ASSIGN");
            }
        } else {
            task.setAssignee(null);
        }

        if (coAssigneeId != null) {
            User coAssignee = userRepository.findById(coAssigneeId).orElse(null);
            task.setCoAssignee(coAssignee);

            // Notify if newly assigned
            if (coAssignee != null && (oldCoAssignee == null || !oldCoAssignee.getId().equals(coAssignee.getId()))) {
                notificationService.createNotification(coAssignee.getId(),
                        "You were assigned as co-assignee on a ticket: " + task.getTitle(), "TASK_ASSIGN");
            }
        } else {
            task.setCoAssignee(null);
        }

        if (sprintId != null) {
            Sprint sprint = sprintRepository.findById(sprintId).orElse(null);
            task.setSprint(sprint);
        }

        if (parentId != null) {
            Task parent = taskRepository.findById(parentId).orElse(null);
            task.setParentTask(parent);
        }

        // Final Environment sync based on state
        if (task.getSprint() != null) {
            task.setEnvironment("SPRINT");
        } else if ("SCRUM".equalsIgnoreCase(task.getProject().getProjectType())) {
            if ("Backlog".equalsIgnoreCase(task.getStatus())) {
                task.setEnvironment("BACKLOG");
            } else {
                task.setEnvironment("BOARD");
            }
        } else {
            task.setEnvironment("BOARD");
        }

        Task saved = taskRepository.save(task);

        // Log transition history
        // Status change
        if (!java.util.Objects.equals(saved.getStatus(), oldStatus)) {
            taskHistoryService.log(saved.getId(), "STATUS_CHANGE", oldStatus, saved.getStatus());
        }

        // Assignee transfer/reassignment
        String oldAssName = (oldAssignee != null && oldAssignee.getName() != null) ? oldAssignee.getName() : "Unassigned";
        String newAssName = (saved.getAssignee() != null && saved.getAssignee().getName() != null) ? saved.getAssignee().getName() : "Unassigned";
        if (!java.util.Objects.equals(oldAssName, newAssName)) {
            taskHistoryService.log(saved.getId(), "ASSIGNEE_CHANGE", oldAssName, newAssName);
        }

        // Partner / Co-assignee change
        String oldCoAssName = (oldCoAssignee != null && oldCoAssignee.getName() != null) ? oldCoAssignee.getName() : "No Partner";
        String newCoAssName = (saved.getCoAssignee() != null && saved.getCoAssignee().getName() != null) ? saved.getCoAssignee().getName() : "No Partner";
        if (!java.util.Objects.equals(oldCoAssName, newCoAssName)) {
            taskHistoryService.log(saved.getId(), "CO_ASSIGNEE_CHANGE", oldCoAssName, newCoAssName);
        }

        // Priority change
        if (!java.util.Objects.equals(saved.getPriority(), oldPriority)) {
            taskHistoryService.log(saved.getId(), "PRIORITY_CHANGE", oldPriority, saved.getPriority());
        }

        if (!java.util.Objects.equals(saved.getStatus(), oldStatus)) {

            activityLogService.log(
                    saved.getProject().getId(),
                    null,
                    "TASK_MOVED",
                    "TASK",
                    saved.getId(),
                    saved.getProject().getProjectKey() != null
                            ? saved.getProject().getProjectKey() + "-" + saved.getId()
                            : "TASK-" + saved.getId(),
                    oldStatus,
                    saved.getStatus(),
                    "Task moved to " + saved.getStatus());

            // Notify Assignee
            if (saved.getAssignee() != null) {
                notificationService.createNotification(saved.getAssignee().getId(),
                        "Your ticket moved to " + saved.getStatus() + ": " + saved.getTitle(), "TASK_UPDATE");
            }

            // Notify Project Lead/Manager
            Project project = saved.getProject();
            if (project != null && project.getCreatedBy() != null) {
                // Avoid duplicate notification if Lead is also the Assignee
                if (saved.getAssignee() == null
                        || !project.getCreatedBy().getId().equals(saved.getAssignee().getId())) {
                    notificationService.createNotification(project.getCreatedBy().getId(),
                            "Ticket moved to " + saved.getStatus() + ": " + saved.getTitle(), "TASK_UPDATE");
                }
            }
        }

        // Sync parent epic if it exists
        if (saved.getParentTask() != null) {
            taskRepository.flush();
            syncEpicStatus(saved.getParentTask().getId());
        }

        return saved;
    }

    public Task getTaskById(Long id) {
        return taskRepository.findById(id).orElseThrow();
    }

    public List<Task> getTasksBySprintId(Long sprintId) {
        return taskRepository.findBySprintIdOrderByOrderIndexAsc(sprintId);
    }

    public List<Task> getTasksByAssigneeId(Long assigneeId) {
        return taskRepository.findByAssigneeId(assigneeId);
    }

    @org.springframework.transaction.annotation.Transactional
    public void deleteTask(Long id) {
        Task task = taskRepository.findById(id).orElseThrow();
        Long parentId = task.getParentTask() != null ? task.getParentTask().getId() : null;

        // Defensive: Clear collections and relationships to avoid FK issues
        task.setSprint(null);
        task.setAssignee(null);

        // If it's a parent, detach children to avoid recursive delete failures
        if (task.getSubTasks() != null) {
            for (Task sub : task.getSubTasks()) {
                sub.setParentTask(null);
                taskRepository.save(sub);
            }
            task.getSubTasks().clear();
        }

        // Explicitly clear comments if any
        if (task.getComments() != null) {
            task.getComments().clear();
        }

        taskRepository.saveAndFlush(task);
        taskRepository.delete(task);
        taskRepository.flush();

        if (parentId != null) {
            syncEpicStatus(parentId);
        }
    }

    public void syncEpicStatus(Long epicId) {
        if (epicId == null)
            return;
        Task epic = taskRepository.findById(epicId).orElse(null);
        if (epic == null || !"EPIC".equalsIgnoreCase(epic.getIssueType()))
            return;

        List<Task> children = taskRepository.findByParentTaskId(epicId);
        if (children.isEmpty())
            return;

        long total = children.size();
        long done = children.stream().filter(t -> "DONE".equalsIgnoreCase(t.getStatus())).count();
        long todo = children.stream().filter(t -> {
            String s = t.getStatus();
            return s == null || "TODO".equalsIgnoreCase(s) || "BACKLOG".equalsIgnoreCase(s) || "TO DO".equalsIgnoreCase(s);
        }).count();

        String newStatus;
        if (done == total) {
            newStatus = "DONE";
        } else if (todo == total) {
            newStatus = "TODO";
        } else {
            newStatus = "IN PROGRESS";
        }

        if (!newStatus.equalsIgnoreCase(epic.getStatus())) {
            epic.setStatus(newStatus);
            taskRepository.save(epic);
            
            // Log epic movement
            activityLogService.log(
                epic.getProject().getId(),
                null,
                "TASK_MOVED",
                "EPIC",
                epic.getId(),
                epic.getProject().getProjectKey() != null
                    ? epic.getProject().getProjectKey() + "-" + epic.getId()
                    : "EPIC-" + epic.getId(),
                null,
                newStatus,
                "Epic status automatically updated to " + newStatus + " based on child tasks"
            );
        }
    }
}
