import React, { useState, useEffect } from 'react';
import {
  X,
  ChevronDown,
  Trash2,
  Paperclip,
  History,
  Bold,
  Italic,
  Search,
  Check,
  Clock,
  ArrowRight,
  Download,
  ExternalLink
} from 'lucide-react';
import api from '../services/api';
import type { User as UserType, Sprint, Task, Comment } from '../types';
import { useNotifications } from '../context/NotificationContext';
import { useAuth } from '../context/AuthContext';
import DOMPurify from 'dompurify';

const getAttachmentName = (fileStr: string) => {
  if (!fileStr) return 'Attachment';
  if (fileStr.includes('#')) {
    const parts = fileStr.split('#');
    return decodeURIComponent(parts[parts.length - 1]);
  }
  if (fileStr.includes('?name=')) {
    const parts = fileStr.split('?name=');
    return decodeURIComponent(parts[parts.length - 1]);
  }
  return fileStr.split('/').pop() || 'Attachment';
};

const cleanUrl = (url: string) => {
  if (!url) return '';
  const hashIdx = url.indexOf('#');
  if (hashIdx !== -1) {
    return url.substring(0, hashIdx);
  }
  const queryIdx = url.indexOf('?name=');
  if (queryIdx !== -1) {
    return url.substring(0, queryIdx);
  }
  return url;
};

const isImageUrl = (url: string) => {
  if (!url) return false;
  if (url.startsWith('data:image/')) return true;
  const name = getAttachmentName(url).toLowerCase();
  return name.endsWith('.jpg') || 
         name.endsWith('.jpeg') || 
         name.endsWith('.png') || 
         name.endsWith('.gif') || 
         name.endsWith('.webp') ||
         name.endsWith('.svg');
};

const toSentenceCase = (str: string) => {
  if (!str) return '—';
  const cleaned = str.replace(/_/g, ' ').trim();
  if (cleaned.length === 0) return '—';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
};

interface TaskDetailModalProps {
  taskId: number;
  projectId: number;
  isOpen: boolean;
  onClose: () => void;
  onUpdate: (task: Task) => void;
  onDelete: (taskId: number) => void;
}

const TaskDetailModal = ({ taskId, projectId, isOpen, onClose, onUpdate, onDelete }: TaskDetailModalProps) => {
  const { user: authUser } = useAuth();
  const { addNotification } = useNotifications();
  const [loading, setLoading] = useState(true);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const [isAssigneeOpen, setIsAssigneeOpen] = useState(false);
  const [isCoAssigneeOpen, setIsCoAssigneeOpen] = useState(false);
  const [assigneeSearch, setAssigneeSearch] = useState('');
  const [coAssigneeSearch, setCoAssigneeSearch] = useState('');
  const [assigneeFocusIndex, setAssigneeFocusIndex] = useState(-1);
  const [coAssigneeFocusIndex, setCoAssigneeFocusIndex] = useState(-1);
  const [task, setTask] = useState<Task | null>(null);
  const [users, setUsers] = useState<UserType[]>([]);
  const [sprints, setSprints] = useState<Sprint[]>([]);
  const [epics, setEpics] = useState<Task[]>([]);
  const [boardColumns, setBoardColumns] = useState<{ id: number; name: string }[]>([]);
  const [comments, setComments] = useState<Comment[]>([]);
  const [commentContent, setCommentContent] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [descriptionMode, setDescriptionMode] = useState<'view' | 'edit' | 'preview'>('view');
  const [activeTab, setActiveTab] = useState<'activity' | 'history'>('activity');
  const [taskHistory, setTaskHistory] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const descriptionEditorRef = React.useRef<HTMLDivElement>(null);
  const commentEditorRef = React.useRef<HTMLDivElement>(null);

  const isAssigned = !!task?.assignee;
  const isManagerOrAdmin = authUser?.role === 'MANAGER' || authUser?.role === 'ADMIN';
  const canReassign = !isAssigned || isManagerOrAdmin;
  const canAssignToMe = authUser && (!task?.assignee || isManagerOrAdmin);

  // Sync editors with state only when necessary (prevents cursor jump)
  useEffect(() => {
    if (descriptionEditorRef.current && descriptionMode === 'edit') {
      const currentHtml = descriptionEditorRef.current.innerHTML;
      if (htmlToMd(currentHtml) !== (task?.description || '')) {
        descriptionEditorRef.current.innerHTML = mdToHtml(task?.description || '');
      }
    }
  }, [task?.description, descriptionMode]);

  useEffect(() => {
    if (commentEditorRef.current) {
      const currentHtml = commentEditorRef.current.innerHTML;
      if (htmlToMd(currentHtml) !== commentContent) {
        commentEditorRef.current.innerHTML = mdToHtml(commentContent);
      }
    }
  }, [commentContent]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!(target as HTMLElement).closest('.dropdown-container')) {
        setIsAssigneeOpen(false);
        setIsCoAssigneeOpen(false);
        setAssigneeFocusIndex(-1);
        setCoAssigneeFocusIndex(-1);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Helper to convert Markdown to HTML for the rich editor
  const mdToHtml = (md: string) => {
    if (!md) return '';
    const rawHtml = md
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/_(.*?)_/g, '<em>$1</em>')
      .replace(/\n/g, '<br>');
    return DOMPurify.sanitize(rawHtml);
  };

  // Helper to convert HTML back to Markdown for storage
  const htmlToMd = (html: string) => {
    return html
      .replace(/<strong>(.*?)<\/strong>/g, '**$1**')
      .replace(/<b>(.*?)<\/b>/g, '**$1**')
      .replace(/<em>(.*?)<\/em>/g, '_$1_')
      .replace(/<i>(.*?)<\/i>/g, '_$1_')
      .replace(/<br>/g, '\n')
      .replace(/<div>(.*?)<\/div>/g, '\n$1')
      .replace(/<[^>]*>/g, ''); // Strip any other tags
  };

  const handleCommand = (target: 'description' | 'comment', command: string) => {
    document.execCommand(command, false);
    if (target === 'description' && descriptionEditorRef.current) {
      setTask(prev => prev ? { ...prev, description: htmlToMd(descriptionEditorRef.current!.innerHTML) } : null);
    } else if (target === 'comment' && commentEditorRef.current) {
      setCommentContent(htmlToMd(commentEditorRef.current!.innerHTML));
    }
  };

  const [newTag, setNewTag] = useState('');

  useEffect(() => {
    if (isOpen && taskId) {
      fetchInitialData();
      fetchTaskHistory();
    }
  }, [isOpen, taskId]);

  const fetchTaskHistory = async () => {
    setHistoryLoading(true);
    try {
      const res = await api.get(`/tasks/${taskId}/history`);
      setTaskHistory(res.data || []);
    } catch (err) {
      console.warn('Could not fetch task history', err);
      setTaskHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  };

  const fetchInitialData = async () => {
    setLoading(true);
    try {
      const [taskRes, usersRes, sprintsRes, commentsRes, epicsRes, colRes] = await Promise.all([
        api.get(`/tasks/${taskId}`),
        api.get('/auth/users'),
        api.get(`/projects/${projectId}/sprints`),
        api.get(`/comments/task/${taskId}`),
        api.get(`/tasks?projectId=${projectId}&issueType=EPIC`),
        api.get(`/columns?projectId=${projectId}`)
      ]);
      setTask(taskRes.data);
      setUsers(usersRes.data);
      setSprints(sprintsRes.data);
      setComments(commentsRes.data || []);
      setEpics((epicsRes.data || []).filter((t: any) => t.issueType === 'EPIC'));
      if (colRes.data?.length > 0) {
        setBoardColumns(colRes.data);
      } else {
        // Fallback defaults
        setBoardColumns([
          { id: 1, name: 'To Do' },
          { id: 2, name: 'In Progress' },
          { id: 3, name: 'Done' },
        ]);
      }
    } catch (err) {
      addNotification('Error', 'Failed to retrieve issue data', 'error');
      onClose();
    } finally {
      setLoading(false);
    }
  };

  const handleUpdate = async (updates: Partial<Task> | any) => {
    if (!task) return;
    try {
      const payload = {
        task: { ...task, ...updates },
        projectId: projectId,
        assigneeId: updates.assigneeId !== undefined ? updates.assigneeId : (task.assignee?.id || null),
        coAssigneeId: updates.coAssigneeId !== undefined ? updates.coAssigneeId : (task.coAssignee?.id || null),
        sprintId: updates.sprintId !== undefined ? updates.sprintId : (task.sprint?.id || null),
        parentId: updates.parentId !== undefined ? updates.parentId : (task.parentTask?.id || null)
      };

      // Clean up the task object before sending to avoid circular refs if any
      if (payload.task.subTasks) delete payload.task.subTasks;
      if (payload.task.parentTask) delete payload.task.parentTask;
      if (payload.task.project) delete payload.task.project;
      if (payload.task.assignee) delete payload.task.assignee;
      if (payload.task.coAssignee) delete payload.task.coAssignee;
      if (payload.task.sprint) delete payload.task.sprint;

      if (updates.sprintId !== undefined) {
        payload.task.environment = updates.sprintId ? 'SPRINT' : 'BACKLOG';
      }

      const res = await api.put(`/tasks/${taskId}`, payload);
      setTask(res.data);
      onUpdate(res.data);
      addNotification('Success', 'Issue updated', 'success');
    } catch (err) {
      addNotification('Error', 'Failed to update issue', 'error');
    } finally {
      // Logic for finishing update
    }
  };

  const handleDelete = async () => {
    if (!window.confirm('Are you sure you want to delete this issue?')) return;
    try {
      await api.delete(`/tasks/${taskId}`);
      onDelete(taskId);
      addNotification('Deleted', 'Issue removed', 'info');
      onClose();
    } catch (err) {
      addNotification('Error', 'Failed to delete issue', 'error');
    }
  };

  const handleAddTag = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && newTag.trim()) {
      e.preventDefault();
      const currentTags = task?.tags || [];
      if (!currentTags.includes(newTag.trim())) {
        const updatedTags = [...currentTags, newTag.trim()];
        handleUpdate({ tags: updatedTags });
      }
      setNewTag('');
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    if (!task) return;
    const updatedTags = (task.tags || []).filter(t => t !== tagToRemove);
    handleUpdate({ tags: updatedTags });
  };

  const handleAddComment = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!commentContent.trim() || !authUser || !taskId) return;

    setSubmittingComment(true);
    try {
      const res = await api.post('/comments', {
        content: commentContent,
        taskId: taskId,
        userId: authUser.id
      });
      setComments([res.data, ...comments]);
      setCommentContent('');
      addNotification('Success', 'Comment added', 'success');
    } catch (err) {
      addNotification('Error', 'Failed to add comment', 'error');
    } finally {
      setSubmittingComment(false);
    }
  };

  const filteredAssignees = users.filter(u =>
    u.name.toLowerCase().includes(assigneeSearch.toLowerCase()) ||
    u.email?.toLowerCase().includes(assigneeSearch.toLowerCase())
  );
  const filteredCoAssignees = users.filter(u =>
    u.name.toLowerCase().includes(coAssigneeSearch.toLowerCase()) ||
    u.email?.toLowerCase().includes(coAssigneeSearch.toLowerCase())
  );

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-[#091E42]/50 z-[2000] flex items-center justify-center p-4">
      <div className="bg-white w-full max-w-5xl h-[85vh] rounded-[3px] shadow-2xl overflow-hidden flex flex-col font-sans">
        {/* Header */}
        <div className="px-8 py-5 border-b border-[#DFE1E6] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex flex-col">
              <span className="text-xs text-[#5E6C84] font-medium uppercase">FT-{taskId}</span>
              <h2 className="text-xl font-semibold text-[#172B4D]">{task?.title || 'Loading...'}</h2>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={handleDelete} className="p-2 hover:bg-[#FFEBE6] text-[#DE350B] rounded-[3px] transition-colors"><Trash2 size={20} /></button>
            <button onClick={onClose} className="p-2 hover:bg-[#F4F5F7] rounded-[3px] text-[#42526E]"><X size={20} /></button>
          </div>
        </div>

        {/* Attachment Preview Lightbox */}
        {previewUrl && (
          <div
            className="fixed inset-0 bg-black/90 z-[3000] flex items-center justify-center p-10 backdrop-blur-sm animate-in fade-in duration-200"
            onClick={() => setPreviewUrl(null)}
          >
            <button
              className="absolute top-6 right-6 text-white/70 hover:text-white transition-colors"
              onClick={() => setPreviewUrl(null)}
            >
              <X size={32} strokeWidth={3} />
            </button>

            <div className="max-w-5xl max-h-full flex flex-col items-center gap-6" onClick={e => e.stopPropagation()}>
              {isImageUrl(previewUrl) ? (
                <img
                  src={cleanUrl(previewUrl)}
                  alt="Attachment Preview"
                  className="max-w-full max-h-[70vh] rounded shadow-2xl object-contain border-4 border-white/10"
                  onError={(e) => {
                    (e.target as any).src = 'https://via.placeholder.com/800x600?text=Preview+Not+Available';
                  }}
                />
              ) : (
                <div className="bg-white/10 backdrop-blur-md p-16 rounded-[4px] border border-white/10 flex flex-col items-center gap-6 text-white min-w-[320px]">
                  <div className="w-16 h-16 rounded-full bg-white/10 flex items-center justify-center text-white">
                    <Paperclip size={32} />
                  </div>
                  <div className="text-center">
                    <h3 className="text-lg font-bold">{getAttachmentName(previewUrl)}</h3>
                    <p className="text-white/60 text-xs mt-1">Preview not available for this file type</p>
                  </div>
                </div>
              )}
              <div className="flex items-center gap-4 flex-wrap justify-center">
                <p className="text-white font-medium text-lg bg-black/50 px-4 py-2 rounded-full border border-white/10">{getAttachmentName(previewUrl)}</p>
                <a
                  href={cleanUrl(previewUrl)}
                  download={getAttachmentName(previewUrl)}
                  className="flex items-center gap-2 px-4 py-2 bg-[#0052CC] text-white rounded-[3px] font-bold hover:bg-[#0047B3] transition-colors shadow-lg"
                >
                  <Download size={16} />
                  Download
                </a>
                <a
                  href={cleanUrl(previewUrl)}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-2 px-4 py-2 bg-white/20 text-white rounded-[3px] font-bold hover:bg-white/30 transition-colors shadow-lg border border-white/20"
                >
                  <ExternalLink size={16} />
                  View
                </a>
                <button
                  className="flex items-center gap-2 px-4 py-2 bg-[#DE350B] text-white rounded-[3px] font-bold hover:bg-[#BF2600] transition-colors shadow-lg"
                  onClick={() => {
                    const newAttachments = task?.attachments?.filter(a => a !== previewUrl);
                    handleUpdate({ attachments: newAttachments });
                    setPreviewUrl(null);
                    addNotification('Info', 'Attachment deleted', 'info');
                  }}
                >
                  <Trash2 size={16} />
                  Delete
                </button>
              </div>
            </div>
          </div>
        )}

        {loading ? (
          <div className="flex-1 flex items-center justify-center">
            <div className="w-12 h-12 border-4 border-[#0052CC] border-t-transparent rounded-full animate-spin"></div>
          </div>
        ) : (
          <div className="flex-1 flex overflow-hidden">
            {/* Left Pane - Content & Activity */}
            <div className="flex-[7] overflow-y-auto p-10 space-y-10 custom-scrollbar bg-white">
              {/* Breadcrumb / Hierarchy */}

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-[13px] font-bold text-[#172B4D]">Description</label>
                  {descriptionMode === 'view' && (
                    <button
                      onClick={() => setDescriptionMode('edit')}
                      className="text-[13px] font-bold text-[#0052CC] hover:underline"
                    >
                      Edit description
                    </button>
                  )}
                </div>

                <div className="group relative border-2 border-[#DFE1E6] rounded-[3px] bg-white overflow-hidden focus-within:border-[#4C9AFF] transition-all">
                  {descriptionMode !== 'view' && (
                    <div className="flex items-center justify-between p-1.5 border-b border-[#DFE1E6] bg-[#F4F5F7]/50">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleCommand('description', 'bold')}
                          className="p-1.5 hover:bg-white rounded transition-colors text-[#42526E]"
                        >
                          <Bold size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCommand('description', 'italic')}
                          className="p-1.5 hover:bg-white rounded transition-colors text-[#42526E]"
                        >
                          <Italic size={14} />
                        </button>
                        <div className="w-px h-4 bg-[#DFE1E6] mx-1" />
                        <button type="button" onClick={() => fileInputRef.current?.click()} className="p-1.5 hover:bg-white rounded transition-colors text-[#42526E]"><Paperclip size={14} /></button>
                      </div>
                    </div>
                  )}

                  {descriptionMode === 'edit' ? (
                    <div
                      ref={descriptionEditorRef}
                      contentEditable
                      autoFocus
                      className="w-full p-4 border-none text-[15px] text-[#172B4D] outline-none min-h-[180px] max-h-[400px] overflow-y-auto bg-white leading-relaxed transition-all"
                      onInput={(e) => {
                        const md = htmlToMd(e.currentTarget.innerHTML);
                        if (md !== (task?.description || '')) {
                          setTask(prev => prev ? { ...prev, description: md } : null);
                        }
                      }}
                    />
                  ) : (
                    <div
                      className={`w-full p-4 text-[15px] text-[#172B4D] min-h-[180px] leading-relaxed transition-all cursor-text whitespace-pre-wrap ${descriptionMode === 'view' ? 'hover:bg-[#F4F5F7]/30' : ''}`}
                      onClick={() => descriptionMode === 'view' && setDescriptionMode('edit')}
                      dangerouslySetInnerHTML={{ __html: mdToHtml(task?.description || '<span class="text-[#A5ADBA] italic">No description provided. Click to add one.</span>') }}
                    />
                  )}

                  {descriptionMode !== 'view' && (
                    <div className="p-2 border-t border-[#DFE1E6] flex justify-end gap-2 bg-[#F4F5F7]/20">
                      <button
                        onClick={() => { setDescriptionMode('view'); fetchInitialData(); }}
                        className="px-3 py-1 text-xs font-bold text-[#42526E] hover:bg-[#EBECF0] rounded"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => { handleUpdate({ description: task?.description }); setDescriptionMode('view'); }}
                        className="px-3 py-1 text-xs font-bold bg-[#0052CC] text-white rounded hover:bg-[#003484]"
                      >
                        Save
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Child Issues / Epic Tasks */}
              {(task?.issueType === 'EPIC' || (task?.subTasks && task.subTasks.length > 0)) && (
                <div className="space-y-4 pt-6 border-t border-[#DFE1E6]">
                  <div className="flex items-center justify-between">
                    <label className="text-[13px] font-bold text-[#172B4D]">Issues in this epic</label>
                    <span className="text-[13px] font-bold text-[#172B4D]/70 bg-[#EBECF0] px-2 py-0.5 rounded">{task.subTasks?.length || 0} tasks</span>
                  </div>

                  <div className="space-y-2">
                    {task.subTasks && task.subTasks.length > 0 ? (
                      task.subTasks.map(sub => (
                        <div key={sub.id} className="flex items-center justify-between p-3 bg-[#F4F5F7] border border-[#DFE1E6] rounded-[3px] group hover:bg-white hover:border-[#0052CC] transition-all">
                          <div className="flex items-center gap-3 overflow-hidden">
                            <div className={`w-3 h-3 rounded-[1px] ${sub.issueType === 'BUG' ? 'bg-[#E54937]' : 'bg-[#4C9AFF]'} flex items-center justify-center`}>
                              <div className="w-1.5 h-1.5 bg-white rounded-full opacity-50" />
                            </div>
                            <span className="text-[12px] font-bold text-[#5E6C84] uppercase min-w-[60px]">FT-{sub.id}</span>
                            <span className="text-[13px] text-[#172B4D] font-medium truncate">{sub.title}</span>
                          </div>
                          <div className="flex items-center gap-3">
                            <span className={`text-[10px] font-black px-2 py-0.5 rounded uppercase tracking-tighter ${sub.status === 'DONE' ? 'bg-[#E3FCEF] text-[#006644]' : 'bg-[#EAE6FF] text-[#403294]'}`}>
                              {sub.status || 'Todo'}
                            </span>
                            <div className="w-6 h-6 rounded-full bg-[#00A3BF] flex items-center justify-center text-[9px] font-black text-white border border-white shadow-sm">
                              {sub.assignee?.name.charAt(0) || '?'}
                            </div>
                          </div>
                        </div>
                      ))
                    ) : (
                      <div className="py-8 border-2 border-dashed border-[#DFE1E6] rounded-[3px] flex flex-col items-center justify-center text-center px-4">
                        <p className="text-sm font-medium text-[#5E6C84]">No tasks linked to this epic yet.</p>
                        <p className="text-[11px] text-[#8993A4] mt-1 italic">Link tasks to this epic from their own detail view.</p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="space-y-3 pt-6 border-t border-[#DFE1E6]">
                <label className="text-[13px] font-bold text-[#172B4D]">Attachments</label>
                {task?.attachments && task.attachments.length > 0 && (
                  <div className="grid grid-cols-2 gap-3 mb-4">
                    {task.attachments.map((file, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between p-3 bg-[#F4F5F7] border border-[#DFE1E6] rounded-[3px] group hover:bg-white hover:shadow-md hover:border-[#0052CC] transition-all cursor-pointer"
                        onClick={() => setPreviewUrl(file)}
                      >
                        <div className="flex items-center gap-3 overflow-hidden">
                          <Paperclip size={14} className="text-[#42526E] shrink-0" />
                          <span className="text-[13px] text-[#0052CC] truncate font-medium hover:underline">{getAttachmentName(file)}</span>
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            const newAttachments = task.attachments?.filter((_, i) => i !== idx);
                            handleUpdate({ attachments: newAttachments });
                            addNotification('Info', 'Attachment removed', 'info');
                          }}
                          className="p-1.5 text-[#6B778C] hover:bg-[#FFEBE6] hover:text-[#DE350B] rounded transition-all ml-2"
                          title="Remove attachment"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div
                  onClick={() => fileInputRef.current?.click()}
                  className="p-10 border-2 border-dashed border-[#DFE1E6] rounded-[3px] flex flex-col items-center justify-center gap-3 bg-[#F4F5F7]/30 group hover:border-[#4C9AFF] hover:bg-white transition-all cursor-pointer"
                >
                  <div className="w-12 h-12 rounded-full bg-white flex items-center justify-center shadow-sm text-[#5E6C84] group-hover:text-[#0052CC] transition-colors">
                    <Paperclip size={20} />
                  </div>
                  <div className="text-center">
                    <p className="text-sm font-bold text-[#172B4D]">Attach files by dragging & dropping</p>
                    <p className="text-xs text-[#5E6C84] mt-1">Select files from your device</p>
                  </div>
                </div>
              </div>

              {/* Activity / History Section */}
              <div className="space-y-6 pt-10 border-t border-[#DFE1E6]">
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setActiveTab('activity')}
                    className={`flex items-center gap-2 px-4 py-2 rounded-t-[3px] text-sm font-black uppercase tracking-tight transition-all border-b-2 ${activeTab === 'activity'
                      ? 'text-[#0052CC] border-[#0052CC] bg-[#DEEBFF]/40'
                      : 'text-[#42526E] border-transparent hover:text-[#172B4D] hover:bg-[#F4F5F7]'
                      }`}
                  >
                    <History size={16} />
                    Activity stream
                  </button>
                  <button
                    onClick={() => { setActiveTab('history'); fetchTaskHistory(); }}
                    className={`flex items-center gap-2 px-4 py-2 rounded-t-[3px] text-sm font-black uppercase tracking-tight transition-all border-b-2 ${activeTab === 'history'
                      ? 'text-[#0052CC] border-[#0052CC] bg-[#DEEBFF]/40'
                      : 'text-[#42526E] border-transparent hover:text-[#172B4D] hover:bg-[#F4F5F7]'
                      }`}
                  >
                    <Clock size={16} />
                    Task history
                  </button>
                </div>

                {activeTab === 'activity' && (
                  <>
                    <div className="flex items-start gap-4">
                      <div className="w-10 h-10 rounded-full bg-[#00A3BF] flex items-center justify-center text-white text-[13px] font-black shrink-0 shadow-lg shadow-cyan-500/20">
                        {authUser?.name.charAt(0)}
                      </div>
                      <div className="flex-1">
                        <div className="relative group border-2 border-[#DFE1E6] rounded-[3px] bg-white overflow-hidden focus-within:border-[#4C9AFF] transition-all">
                          <div className="flex items-center justify-between p-1.5 border-b border-[#DFE1E6] bg-[#F4F5F7]/50">
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleCommand('comment', 'bold')}
                                className="p-1.5 hover:bg-white rounded transition-colors text-[#42526E]"
                              >
                                <Bold size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCommand('comment', 'italic')}
                                className="p-1.5 hover:bg-white rounded transition-colors text-[#42526E]"
                              >
                                <Italic size={14} />
                              </button>
                              <div className="w-px h-4 bg-[#DFE1E6] mx-1" />
                              <button type="button" onClick={() => fileInputRef.current?.click()} className="p-1.5 hover:bg-white rounded transition-colors text-[#42526E]"><Paperclip size={14} /></button>
                            </div>
                          </div>

                          <div
                            ref={commentEditorRef}
                            contentEditable
                            className="w-full p-4 border-none text-[14px] text-[#172B4D] outline-none min-h-[100px] max-h-[300px] overflow-y-auto bg-white leading-relaxed transition-all"
                            onInput={(e) => {
                              const md = htmlToMd(e.currentTarget.innerHTML);
                              if (md !== commentContent) {
                                setCommentContent(md);
                              }
                            }}
                          />
                          {!commentContent && (
                            <div className="absolute top-[48px] left-4 text-[#A5ADBA] text-sm pointer-events-none italic">
                              Add a thought or update...
                            </div>
                          )}
                        </div>
                        {commentContent.trim() && (
                          <div className="flex gap-2 mt-3 animate-in fade-in slide-in-from-top-2 duration-300">
                            <button
                              onClick={() => handleAddComment()}
                              disabled={submittingComment}
                              className="bg-[#0052CC] text-white px-5 py-2 rounded-[3px] text-[13px] font-black hover:bg-[#003484] transition-all disabled:opacity-50 flex items-center gap-2 shadow-lg shadow-blue-500/20"
                            >
                              {submittingComment ? 'Posting...' : 'Post Comment'}
                            </button>
                            <button
                              onClick={() => setCommentContent('')}
                              className="text-[#42526E] px-4 py-2 rounded-[3px] text-[13px] font-black hover:bg-[#EBECF0] transition-all"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Comment Feed */}
                    <div className="space-y-8 pt-6">
                      {comments.map((comment) => (
                        <div key={comment.id} className="flex items-start gap-4 group animate-in fade-in slide-in-from-bottom-2 duration-300">
                          <div className="w-10 h-10 rounded-full bg-[#F4F5F7] flex items-center justify-center text-[#172B4D] text-[13px] font-black shrink-0 border border-[#DFE1E6]">
                            {comment.user?.name.charAt(0)}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-baseline gap-3 mb-2">
                              <span className="text-[14px] font-black text-[#172B4D]">{comment.user?.name}</span>
                              <span className="text-[11px] font-bold text-[#5E6C84] uppercase tracking-widest">{new Date(comment.createdAt).toLocaleDateString()}</span>
                            </div>
                            <div className="text-[14px] text-[#172B4D] leading-relaxed bg-[#F4F5F7]/50 p-4 rounded-[3px] border border-[#DFE1E6]/30 group-hover:bg-white group-hover:border-[#DFE1E6] transition-all whitespace-pre-wrap">
                              {comment.content ? (
                                comment.content.split('\n').map((line, i) => {
                                  let content: any = line;
                                  content = content.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
                                  content = content.replace(/_(.*?)_/g, '<em>$1</em>');
                                  return <div key={i} dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(content) || '&nbsp;' }} />;
                                })
                              ) : comment.content}
                            </div>
                            <div className="flex gap-4 mt-3 opacity-0 group-hover:opacity-100 transition-opacity">
                              <button className="text-[11px] font-black text-[#5E6C84] hover:text-[#0052CC] uppercase tracking-tighter">Edit</button>
                              <button className="text-[11px] font-black text-[#5E6C84] hover:text-[#DE350B] uppercase tracking-tighter">Delete</button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {activeTab === 'history' && (
                  <div className="space-y-1 pt-2">
                    {historyLoading ? (
                      <div className="flex items-center justify-center py-12">
                        <div className="w-8 h-8 border-3 border-[#0052CC] border-t-transparent rounded-full animate-spin"></div>
                      </div>
                    ) : taskHistory.length === 0 ? (
                      <div className="py-12 text-center">
                        <Clock size={32} className="mx-auto text-[#A5ADBA] mb-3" />
                        <p className="text-sm font-medium text-[#5E6C84]">No history recorded yet</p>
                        <p className="text-xs text-[#8993A4] mt-1 italic">Changes to this task will appear here.</p>
                      </div>
                    ) : (
                      <div className="relative">
                        {/* Timeline line */}
                        <div className="absolute left-5 top-0 bottom-0 w-0.5 bg-[#1F6FEB]/30" />
                        {taskHistory.map((entry, idx) => {
                          const changeLabels: Record<string, string> = {
                            CREATED: 'Task created',
                            STATUS_CHANGE: 'Status changed',
                            ASSIGNEE_CHANGE: 'Assignee changed',
                            CO_ASSIGNEE_CHANGE: 'Partner changed',
                            PRIORITY_CHANGE: 'Priority changed',
                          };
                          const label = changeLabels[entry.changeType] || toSentenceCase(entry.changeType);
                          const date = new Date(entry.createdAt);

                          // Custom formatter for the performer's name
                          const performer = toSentenceCase(entry.performedBy || 'System');
                          const fromVal = toSentenceCase(entry.fromValue);
                          const toVal = toSentenceCase(entry.toValue);

                          return (
                            <div key={entry.id || idx} className="relative flex items-start gap-4 pb-6 pl-12 group">
                              {/* Timeline dot */}
                              <div className="absolute left-3 top-1.5 w-4 h-4 rounded-full border-2 border-white shadow-sm flex items-center justify-center bg-[#0B3D91]" />

                              <div className="flex-1 bg-white rounded-[3px] p-4 border border-[#DFE1E6] group-hover:border-[#1F6FEB] group-hover:shadow-md transition-all">
                                <div className="flex items-center justify-between mb-2 text-[13px] text-[#172B4D]">
                                  <span className="font-black text-[#0B3D91]">
                                    {label} <span className="text-[#172B4D] font-normal">by {performer}</span>
                                  </span>
                                  <span className="font-normal text-[#172B4D]/70">
                                    {date.toLocaleDateString()} {date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                  </span>
                                </div>
                                {entry.changeType === 'CREATED' ? (
                                  <p className="text-[13px] text-[#172B4D]">
                                    Task was created with status <span className="font-bold text-[#1F6FEB]">{toVal}</span>
                                  </p>
                                ) : (
                                  <div className="flex items-center gap-2 text-[13px] text-[#172B4D]">
                                    <span className="px-2 py-0.5 bg-[#1F6FEB]/10 rounded text-[13px] font-bold text-[#0B3D91]">{fromVal}</span>
                                    <ArrowRight size={14} className="text-[#172B4D]/60 shrink-0" />
                                    <span className="px-2 py-0.5 bg-[#1F6FEB]/20 rounded text-[13px] font-bold text-[#1F6FEB]">{toVal}</span>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Right Pane - Attributes & Metadata */}
            <div className="flex-[4.5] bg-[#FAFBFC] overflow-y-auto p-10 space-y-10 border-l border-[#DFE1E6]">
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-[13px] font-bold text-[#172B4D]">Current status</label>
                  <div className="relative">
                    <select
                      className="w-full p-2.5 bg-white border-2 border-[#DFE1E6] rounded-[3px] text-sm font-black text-[#172B4D] appearance-none outline-none focus:border-[#4C9AFF] transition-all cursor-pointer pr-10"
                      value={task?.status || ''}
                      onChange={(e) => handleUpdate({ status: e.target.value })}
                    >
                      {boardColumns.map(col => (
                        <option key={col.id} value={col.name}>{col.name}</option>
                      ))}
                    </select>
                    <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#42526E] pointer-events-none" />
                  </div>
                </div>

                <div className="space-y-1.5 dropdown-container relative">
                  <div className="flex items-center justify-between">
                    <label className="text-[13px] font-bold text-[#172B4D]">Assignee</label>
                    {canAssignToMe && (
                      <button
                        type="button"
                        onClick={() => handleUpdate({ assigneeId: authUser.id })}
                        className="text-[13px] font-bold text-[#0052CC] hover:underline cursor-pointer"
                      >
                        Assign to me
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    {!canReassign ? (
                      <div className="w-full p-2 border border-[#DFE1E6] rounded-[3px] text-sm text-[#172B4D] flex items-center gap-2 bg-[#F4F5F7]/50 h-10 font-bold">
                        <div className="w-5 h-5 rounded-full bg-[#00A3BF] flex items-center justify-center text-white text-[9px] font-bold shrink-0">
                          {task?.assignee?.name.charAt(0)}
                        </div>
                        <span>
                          {task?.assignee?.name}
                        </span>
                      </div>
                    ) : isAssigneeOpen || !task?.assignee ? (
                      <div className="relative w-full flex items-center">
                        <Search size={14} className="absolute left-3 text-[#5E6C84]" />
                        <input
                          autoFocus={isAssigneeOpen}
                          type="text"
                          placeholder="Search assignee..."
                          className="w-full pl-9 pr-8 py-2 border-2 border-[#DFE1E6] hover:bg-[#F4F5F7] focus:bg-white focus:border-[#4C9AFF] rounded-[3px] text-sm text-[#172B4D] outline-none transition-all h-10 font-bold"
                          value={assigneeSearch}
                          onChange={e => {
                            setAssigneeSearch(e.target.value);
                            setAssigneeFocusIndex(-1);
                            if (!isAssigneeOpen) {
                              setIsAssigneeOpen(true);
                              setIsCoAssigneeOpen(false);
                            }
                          }}
                          onFocus={() => {
                            if (!isAssigneeOpen) {
                              setIsAssigneeOpen(true);
                              setIsCoAssigneeOpen(false);
                              setAssigneeFocusIndex(-1);
                            }
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!isAssigneeOpen) {
                              setIsAssigneeOpen(true);
                              setIsCoAssigneeOpen(false);
                              setAssigneeFocusIndex(-1);
                            }
                          }}
                          onKeyDown={e => {
                            const totalOptions = filteredAssignees.length + 1; // 1 for Unassigned
                            if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              setAssigneeFocusIndex(prev => (prev + 1) % totalOptions);
                            } else if (e.key === 'ArrowUp') {
                              e.preventDefault();
                              setAssigneeFocusIndex(prev => (prev - 1 + totalOptions) % totalOptions);
                            } else if (e.key === 'Enter') {
                              e.preventDefault();
                              if (assigneeFocusIndex === 0) {
                                handleUpdate({ assigneeId: null });
                                setIsAssigneeOpen(false);
                              } else if (assigneeFocusIndex > 0 && assigneeFocusIndex <= filteredAssignees.length) {
                                const selectedUser = filteredAssignees[assigneeFocusIndex - 1];
                                handleUpdate({ assigneeId: selectedUser.id });
                                setIsAssigneeOpen(false);
                              } else {
                                if (filteredAssignees.length > 0) {
                                  handleUpdate({ assigneeId: filteredAssignees[0].id });
                                  setIsAssigneeOpen(false);
                                }
                              }
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              setIsAssigneeOpen(false);
                            }
                          }}
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            setIsAssigneeOpen(!isAssigneeOpen);
                          }}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-[#42526E] hover:text-[#172B4D] focus:outline-none z-10 flex items-center justify-center cursor-pointer"
                        >
                          <ChevronDown size={14} className={`transition-transform ${isAssigneeOpen ? 'rotate-180' : ''}`} />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsAssigneeOpen(true);
                          setIsCoAssigneeOpen(false);
                          setAssigneeSearch('');
                          setAssigneeFocusIndex(-1);
                        }}
                        className="w-full p-2 border-2 border-[#DFE1E6] hover:bg-[#F4F5F7] rounded-[3px] text-sm text-[#172B4D] flex items-center gap-2 bg-white transition-all h-10 text-left font-bold"
                      >
                        <div className="w-5 h-5 rounded-full bg-[#00A3BF] flex items-center justify-center text-white text-[9px] font-bold shrink-0">
                          {task.assignee.name.charAt(0)}
                        </div>
                        <span>
                          {task.assignee.name}
                        </span>
                        <ChevronDown size={14} className="ml-auto text-[#42526E]" />
                      </button>
                    )}

                    {canReassign && isAssigneeOpen && (
                      <div className="absolute top-full left-0 w-full mt-1 bg-white border border-[#DFE1E6] rounded-[3px] shadow-2xl z-[2100] flex flex-col overflow-hidden animate-in fade-in slide-in-from-top-1 duration-200">
                        <div className="max-h-48 overflow-y-auto custom-scrollbar py-1">
                          <button
                            type="button"
                            onClick={() => {
                              handleUpdate({ assigneeId: null });
                              setIsAssigneeOpen(false);
                            }}
                            className={`w-full text-left px-3 py-2 text-sm hover:bg-[#F4F5F7] font-semibold text-[#5E6C84] border-2 rounded-[3px] transition-all ${assigneeFocusIndex === 0 ? 'bg-[#DEEBFF]/30 border-[#4C9AFF]' : 'border-transparent'}`}
                          >
                            Unassigned
                          </button>
                          {filteredAssignees.map((u, idx) => {
                            const optionIndex = idx + 1;
                            return (
                              <button
                                key={u.id}
                                type="button"
                                onClick={() => {
                                  handleUpdate({ assigneeId: u.id });
                                  setIsAssigneeOpen(false);
                                }}
                                className={`w-full text-left px-3 py-2 text-sm hover:bg-[#F4F5F7] flex items-center gap-2 font-bold border-2 rounded-[3px] transition-all ${assigneeFocusIndex === optionIndex ? 'bg-[#DEEBFF]/30 border-[#4C9AFF]' : 'border-transparent'}`}
                              >
                                <div className="w-5 h-5 rounded-full bg-[#00A3BF] flex items-center justify-center text-white text-[9px] font-bold shrink-0">
                                  {u.name.charAt(0)}
                                </div>
                                {u.name}
                                {task?.assignee?.id === u.id && <Check size={14} className="ml-auto text-[#0052CC]" />}
                              </button>
                            );
                          })}
                          {filteredAssignees.length === 0 && (
                            <div className="px-3 py-3 text-sm text-[#5E6C84] text-center italic">
                              No matching users
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5 dropdown-container relative">
                  <div className="flex items-center justify-between">
                    <label className="text-[13px] font-bold text-[#172B4D]">Co assignee</label>
                  </div>
                  <div className="relative">
                    {isCoAssigneeOpen || !task?.coAssignee ? (
                      <div className="relative w-full flex items-center">
                        <Search size={14} className="absolute left-3 text-[#5E6C84]" />
                        <input
                          autoFocus={isCoAssigneeOpen}
                          type="text"
                          placeholder="Search co-assignee..."
                          className="w-full pl-9 pr-8 py-2 border-2 border-[#DFE1E6] hover:bg-[#F4F5F7] focus:bg-white focus:border-[#4C9AFF] rounded-[3px] text-sm text-[#172B4D] outline-none transition-all h-10 font-bold"
                          value={coAssigneeSearch}
                          onChange={e => {
                            setCoAssigneeSearch(e.target.value);
                            setCoAssigneeFocusIndex(-1);
                            if (!isCoAssigneeOpen) {
                              setIsCoAssigneeOpen(true);
                              setIsAssigneeOpen(false);
                            }
                          }}
                          onFocus={() => {
                            if (!isCoAssigneeOpen) {
                              setIsCoAssigneeOpen(true);
                              setIsAssigneeOpen(false);
                              setCoAssigneeFocusIndex(-1);
                            }
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!isCoAssigneeOpen) {
                              setIsCoAssigneeOpen(true);
                              setIsAssigneeOpen(false);
                              setCoAssigneeFocusIndex(-1);
                            }
                          }}
                          onKeyDown={e => {
                            const totalOptions = filteredCoAssignees.length + 1; // 1 for No Partner
                            if (e.key === 'ArrowDown') {
                              e.preventDefault();
                              setCoAssigneeFocusIndex(prev => (prev + 1) % totalOptions);
                            } else if (e.key === 'ArrowUp') {
                              e.preventDefault();
                              setCoAssigneeFocusIndex(prev => (prev - 1 + totalOptions) % totalOptions);
                            } else if (e.key === 'Enter') {
                              e.preventDefault();
                              if (coAssigneeFocusIndex === 0) {
                                handleUpdate({ coAssigneeId: null });
                                setIsCoAssigneeOpen(false);
                              } else if (coAssigneeFocusIndex > 0 && coAssigneeFocusIndex <= filteredCoAssignees.length) {
                                const selectedUser = filteredCoAssignees[coAssigneeFocusIndex - 1];
                                handleUpdate({ coAssigneeId: selectedUser.id });
                                setIsCoAssigneeOpen(false);
                              } else {
                                if (filteredCoAssignees.length > 0) {
                                  handleUpdate({ coAssigneeId: filteredCoAssignees[0].id });
                                  setIsCoAssigneeOpen(false);
                                }
                              }
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              setIsCoAssigneeOpen(false);
                            }
                          }}
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            e.preventDefault();
                            setIsCoAssigneeOpen(!isCoAssigneeOpen);
                          }}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-[#42526E] hover:text-[#172B4D] focus:outline-none z-10 flex items-center justify-center cursor-pointer"
                        >
                          <ChevronDown size={14} className={`transition-transform ${isCoAssigneeOpen ? 'rotate-180' : ''}`} />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsCoAssigneeOpen(true);
                          setIsAssigneeOpen(false);
                          setCoAssigneeSearch('');
                          setCoAssigneeFocusIndex(-1);
                        }}
                        className="w-full p-2 border-2 border-[#DFE1E6] hover:bg-[#F4F5F7] rounded-[3px] text-sm text-[#172B4D] flex items-center gap-2 bg-white transition-all h-10 text-left font-bold"
                      >
                        <div className="w-5 h-5 rounded-full bg-[#1F6FEB] flex items-center justify-center text-white text-[9px] font-bold shrink-0">
                          {task.coAssignee.name.charAt(0)}
                        </div>
                        <span>
                          {task.coAssignee.name}
                        </span>
                        <ChevronDown size={14} className="ml-auto text-[#42526E]" />
                      </button>
                    )}

                    {isCoAssigneeOpen && (
                      <div className="absolute top-full left-0 w-full mt-1 bg-white border border-[#DFE1E6] rounded-[3px] shadow-2xl z-[2100] flex flex-col overflow-hidden animate-in fade-in slide-in-from-top-1 duration-200">
                        <div className="max-h-48 overflow-y-auto custom-scrollbar py-1">
                          <button
                            type="button"
                            onClick={() => {
                              handleUpdate({ coAssigneeId: null });
                              setIsCoAssigneeOpen(false);
                            }}
                            className={`w-full text-left px-3 py-2 text-sm hover:bg-[#F4F5F7] font-semibold text-[#5E6C84] border-2 rounded-[3px] transition-all ${coAssigneeFocusIndex === 0 ? 'bg-[#DEEBFF]/30 border-[#4C9AFF]' : 'border-transparent'}`}
                          >
                            No Partner / Co-Assignee
                          </button>
                          {filteredCoAssignees.map((u, idx) => {
                            const optionIndex = idx + 1;
                            return (
                              <button
                                key={u.id}
                                type="button"
                                onClick={() => {
                                  handleUpdate({ coAssigneeId: u.id });
                                  setIsCoAssigneeOpen(false);
                                }}
                                className={`w-full text-left px-3 py-2 text-sm hover:bg-[#F4F5F7] flex items-center gap-2 font-bold border-2 rounded-[3px] transition-all ${coAssigneeFocusIndex === optionIndex ? 'bg-[#DEEBFF]/30 border-[#4C9AFF]' : 'border-transparent'}`}
                              >
                                <div className="w-5 h-5 rounded-full bg-[#1F6FEB] flex items-center justify-center text-white text-[9px] font-bold shrink-0">
                                  {u.name.charAt(0)}
                                </div>
                                {u.name}
                                {task?.coAssignee?.id === u.id && <Check size={14} className="ml-auto text-[#0052CC]" />}
                              </button>
                            );
                          })}
                          {filteredCoAssignees.length === 0 && (
                            <div className="px-3 py-3 text-sm text-[#5E6C84] text-center italic">
                              No matching users
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[13px] font-bold text-[#172B4D]">Sprint</label>
                  <div className="relative">
                    <select
                      className="w-full p-2.5 bg-white border-2 border-[#DFE1E6] rounded-[3px] text-sm font-black text-[#172B4D] appearance-none outline-none focus:border-[#4C9AFF] transition-all cursor-pointer pr-10"
                      value={task?.sprint?.id || ''}
                      onChange={(e) => handleUpdate({ sprintId: e.target.value ? Number(e.target.value) : null })}
                    >
                      <option value="">None</option>
                      {sprints.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                    <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#42526E] pointer-events-none" />
                  </div>
                </div>

                {task?.issueType !== 'EPIC' && (
                  <div className="space-y-1.5">
                    <label className="text-[13px] font-bold text-[#172B4D]">Parent epic</label>
                    <div className="relative">
                      <select
                        className="w-full p-2.5 bg-white border-2 border-[#DFE1E6] rounded-[3px] text-sm font-black text-[#172B4D] appearance-none outline-none focus:border-[#4C9AFF] transition-all cursor-pointer pr-10"
                        value={task?.parentTask?.id || ''}
                        onChange={(e) => handleUpdate({ parentId: e.target.value ? Number(e.target.value) : null })}
                      >
                        <option value="">None</option>
                        {epics.filter(e => e.id !== task?.id).map(e => <option key={e.id} value={e.id}>{e.title}</option>)}
                      </select>
                      <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#42526E] pointer-events-none" />
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-6">
                <div className="space-y-1.5">
                  <label className="text-[13px] font-bold text-[#172B4D]">Priority</label>
                  <div className="relative">
                    <select
                      className="w-full p-2.5 bg-white border-2 border-[#DFE1E6] rounded-[3px] text-sm font-black text-[#172B4D] appearance-none outline-none focus:border-[#4C9AFF] transition-all cursor-pointer pr-10"
                      value={task?.priority || ''}
                      onChange={(e) => handleUpdate({ priority: e.target.value })}
                    >
                      <option value="HIGH">High</option>
                      <option value="MEDIUM">Medium</option>
                      <option value="LOW">Low</option>
                    </select>
                    <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#42526E] pointer-events-none" />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="text-[13px] font-bold text-[#172B4D]">Story points</label>
                  <input
                    type="number"
                    className="w-full p-2.5 bg-white border-2 border-[#DFE1E6] rounded-[3px] text-sm font-black text-[#172B4D] outline-none focus:border-[#4C9AFF] transition-all"
                    value={task?.storyPoints || 0}
                    onChange={(e) => setTask(prev => prev ? { ...prev, storyPoints: Number(e.target.value) } : null)}
                    onBlur={() => handleUpdate({ storyPoints: task?.storyPoints })}
                  />
                </div>
              </div>

              <div className="pt-10 border-t border-[#DFE1E6] space-y-6">
                <div className="flex flex-col gap-1">
                  <label className="text-[13px] font-bold text-[#172B4D]">Labels</label>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {(task?.tags || []).map((tag, i) => (
                      <span key={i} className="flex items-center gap-1.5 px-2.5 py-1 bg-[#EBECF0] text-[11px] font-black text-[#172B4D] rounded-[3px] border border-[#DFE1E6]">
                        {tag}
                        <X size={12} className="cursor-pointer hover:text-[#DE350B] transition-colors" onClick={() => handleRemoveTag(tag)} />
                      </span>
                    ))}
                    <input
                      className="text-[11px] font-bold outline-none bg-transparent py-1 px-2 focus:bg-white rounded transition-colors"
                      placeholder="+ Add Label"
                      value={newTag}
                      onChange={(e) => setNewTag(e.target.value)}
                      onKeyDown={handleAddTag}
                    />
                  </div>
                </div>

                <div className="space-y-4 pt-4 text-[11px] font-bold text-[#6B778C] uppercase tracking-wider">
                  <div className="flex justify-between items-center bg-[#F4F5F7] p-3 rounded-[3px]">
                    <span>Created</span>
                    <span className="text-[#172B4D]">{task?.createdAt ? new Date(task.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'N/A'}</span>
                  </div>
                  <div className="flex justify-between items-center p-3">
                    <span>Last Updated</span>
                    <span className="text-[#172B4D]">{task?.updatedAt ? new Date(task.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'N/A'}</span>
                  </div>
                </div>
              </div>

              <div className="pt-6">
                <button
                  onClick={onClose}
                  className="w-full py-3 bg-[#172B4D] text-white rounded-[3px] text-sm font-black hover:bg-black transition-all shadow-lg active:scale-95"
                >
                  Done & Close
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      <input
        type="file"
        ref={fileInputRef}
        className="hidden"
        multiple
        onChange={(e) => {
          const files = e.target.files;
          if (files && files.length > 0) {
            const blobUrls = Array.from(files).map(f => {
              const url = URL.createObjectURL(f);
              return `${url}#${encodeURIComponent(f.name)}`;
            });
            handleUpdate({ attachments: [...(task?.attachments || []), ...blobUrls] });
            addNotification('Success', `${files.length} file(s) attached. Click to preview.`, 'success');
          }
          e.target.value = '';
        }}
      />
    </div>
  );
};

export default TaskDetailModal;
