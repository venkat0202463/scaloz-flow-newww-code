import { useEffect, useState, useRef, useMemo } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  Plus,
  Layers,
  ChevronRight,
  ChevronDown,
  Search,
  Layout,
  Users,
  Zap,
  CheckCircle,
} from 'lucide-react';
import api from '../services/api';
import type { Task, Project, User } from '../types';
import CreateIssueModal from '../components/CreateIssueModal';
import TaskDetailModal from '../components/TaskDetailModal';

const STATUS_COLORS: Record<string, string> = {
  'TODO': '#5E6C84',
  'TO DO': '#5E6C84',
  'BACKLOG': '#5E6C84',
  'IN PROGRESS': '#0052CC',
  'IN REVIEW': '#6554C0',
  'UAT': '#FF991F',
  'DONE': '#36B37E'
};

const RoadmapPage = () => {
  const { id } = useParams();
  const [project, setProject] = useState<Project | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [users, setUsers] = useState<User[]>([]);

  // Modals
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [activeTaskId, setActiveTaskId] = useState<number | null>(null);
  const [createType, setCreateType] = useState<'EPIC' | 'TASK'>('TASK');
  const [createParentId, setCreateParentId] = useState<number | null>(null);

  // Filters & View
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [assigneeFilter, setAssigneeFilter] = useState('ALL');
  const [expandedEpics, setExpandedEpics] = useState<Set<number>>(new Set());

  // Timeline State
  const [viewDate] = useState(new Date());
  const timelineRef = useRef<HTMLDivElement>(null);

  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const getTimelineMonths = () => {
    const res = [];
    const start = new Date(viewDate);
    start.setMonth(start.getMonth() - 1);
    for (let i = 0; i < 6; i++) {
      const d = new Date(start);
      d.setMonth(d.getMonth() + i);
      res.push(d);
    }
    return res;
  };

  const timelineMonths = getTimelineMonths();

  useEffect(() => {
    fetchData();
  }, [id]);

  const fetchData = async () => {
    try {
      const [projRes, taskRes, usersRes] = await Promise.all([
        api.get(`/projects/${id}`),
        api.get(`/tasks?projectId=${id}`),
        api.get('/auth/users')
      ]);
      setProject(projRes.data);
      setTasks(taskRes.data);
      setUsers(usersRes.data);
    } catch (error) {
      console.error("Error fetching roadmap data", error);
    } finally {
      setLoading(false);
    }
  };

  const openDetail = (taskId: number) => {
    setActiveTaskId(taskId);
    setIsDetailModalOpen(true);
  };

  const toggleEpic = (epicId: number) => {
    const next = new Set(expandedEpics);
    if (next.has(epicId)) next.delete(epicId);
    else next.add(epicId);
    setExpandedEpics(next);
  };

  const getTaskPosition = (task: Task) => {
    const start = new Date(task.createdAt || new Date());
    const end = task.dueDate ? new Date(task.dueDate) : new Date(start.getTime() + 14 * 24 * 60 * 60 * 1000);

    const startOfTimeline = timelineMonths[0];

    const getPos = (date: Date) => {
      const monthDiff = (date.getFullYear() - startOfTimeline.getFullYear()) * 12 + (date.getMonth() - startOfTimeline.getMonth());
      const daysInMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
      const dayOffset = (date.getDate() / daysInMonth) * 300;
      return (monthDiff * 300) + dayOffset;
    };

    const left = getPos(start);
    const right = getPos(end);

    return {
      left: Math.max(0, left),
      width: Math.max(60, right - left)
    };
  };

  // Main grouping and filtering logic for the roadmap list
  const groupedTasks = useMemo(() => {
    const filtered = tasks.filter(t => {
      const matchesSearch = t.title.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesStatus = statusFilter === 'ALL' || t.status?.toUpperCase() === statusFilter;
      const matchesAssignee = assigneeFilter === 'ALL' || t.assignee?.id === Number(assigneeFilter);
      return matchesSearch && matchesStatus && matchesAssignee;
    });

    const epicsList = filtered.filter(t => t.issueType === 'EPIC');
    const standaloneTasks = filtered.filter(t => t.issueType !== 'EPIC' && (!t.parentTask && !t.parentId));
    
    const res: any[] = [];
    epicsList.forEach(epic => {
      res.push({ ...epic, isEpic: true });
      if (expandedEpics.has(epic.id)) {
        const subtasks = filtered.filter(t => t.parentId === epic.id || (t.parentTask && t.parentTask.id === epic.id));
        subtasks.forEach(st => res.push({ ...st, isChild: true }));
      }
    });

    if (standaloneTasks.length > 0) {
      standaloneTasks.forEach(t => res.push(t));
    }

    return res;
  }, [tasks, searchQuery, statusFilter, assigneeFilter, expandedEpics]);

  if (loading) return (
    <div className="flex items-center justify-center h-full">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#0052CC]"></div>
    </div>
  );

  return (
    <div className="flex flex-col h-full bg-white font-sans overflow-hidden print:p-0">
      {/* Product Level Header */}
      <div className="px-10 py-6 bg-white border-b border-[#DFE1E6] shrink-0 print:hidden">
        <div className="flex items-center gap-2 text-[11px] text-[#5E6C84] mb-3 uppercase font-bold tracking-widest">
           <Link to="/dashboard/projects" className="hover:text-[#172B4D]">Projects</Link>
           <ChevronRight size={14} />
           <Link to={`/dashboard/project-details/${id}`} className="hover:text-[#172B4D]">{project?.name || 'Loading Project...'}</Link>
           <ChevronRight size={14} />
           <span className="text-[#172B4D]">Roadmap</span>
        </div>
        
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
             <div className="w-12 h-12 bg-[#0052CC] text-white rounded-lg flex items-center justify-center shadow-lg shadow-blue-500/20">
                <Layers size={24} />
             </div>
             <div>
                <h1 className="section-title tracking-tighter">Strategic Roadmap</h1>
                <p className="section-subtitle mt-1">Plan and track high-level project deliverables.</p>
             </div>
          </div>
          <div className="flex items-center gap-3">
            <button 
               onClick={() => { setCreateType('TASK'); setCreateParentId(null); setIsCreateModalOpen(true); }} 
               className="bg-[#0052CC] text-white px-5 py-2 rounded-md font-bold text-[13px] hover:bg-[#003484] shadow-xl shadow-blue-500/20 transition-all flex items-center gap-2"
            >
               <Plus size={16} /> Create Task
            </button>
          </div>
        </div>

        {/* Product Level Filter Bar */}
        <div className="flex items-center gap-4 mt-8 pt-6 border-t border-[#F4F5F7]">
           <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-[#5E6C84]" size={16} />
              <input 
                 type="text" 
                 placeholder="Search roadmap..." 
                 className="bg-[#F4F5F7] border-2 border-transparent focus:bg-white focus:border-[#4C9AFF] rounded-md py-2 pl-10 pr-4 text-[13px] w-64 outline-none transition-all"
                 value={searchQuery}
                 onChange={e => setSearchQuery(e.target.value)}
              />
           </div>
           
           <div className="flex items-center gap-2">
              <span className="text-[11px] font-black text-[#5E6C84] uppercase tracking-widest mr-2">Filters:</span>
              <select 
                 className="bg-white border-2 border-[#DFE1E6] rounded-md px-3 py-1.5 text-[12px] font-bold text-[#172B4D] outline-none hover:bg-[#F4F5F7] transition-colors"
                 value={statusFilter}
                 onChange={e => setStatusFilter(e.target.value)}
              >
                 <option value="ALL">All Statuses</option>
                 <option value="TODO">To Do</option>
                 <option value="IN PROGRESS">In Progress</option>
                 <option value="DONE">Done</option>
              </select>
              
              <select 
                 className="bg-white border-2 border-[#DFE1E6] rounded-md px-3 py-1.5 text-[12px] font-bold text-[#172B4D] outline-none hover:bg-[#F4F5F7] transition-colors"
                 value={assigneeFilter}
                 onChange={e => setAssigneeFilter(e.target.value)}
              >
                 <option value="ALL">All Assignees</option>
                 {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
           </div>
           
           <div className="ml-auto">
              {/* Actions removed as requested */}
           </div>
        </div>
      </div>

      {/* Timeline Workbench */}
      <div className="flex-1 flex overflow-hidden">
        {/* Sidebar - Epic/Task Hierarchy */}
        <div className="w-[450px] border-r border-[#DFE1E6] flex flex-col shrink-0 bg-white">
          <div className="h-12 flex items-center px-6 border-b border-[#DFE1E6] bg-[#F4F5F7]/30">
            <div className="w-[240px] text-[10px] font-black text-[#5E6C84] uppercase tracking-widest">Task</div>
            <div className="w-[100px] text-[10px] font-black text-[#5E6C84] uppercase tracking-widest">Assignee</div>
            <div className="flex-1 text-[10px] font-black text-[#5E6C84] uppercase tracking-widest">Status</div>
          </div>
          
          <div className="flex-1 overflow-y-auto custom-scrollbar">
            {groupedTasks.map((task: any) => (
              <div
                key={`${task.id}-${task.isChild ? 'child' : 'epic'}`}
                className={`h-14 flex items-center px-6 border-b border-[#F4F5F7] hover:bg-[#F4F5F7]/50 cursor-pointer group transition-all relative ${task.isEpic ? 'bg-white' : 'bg-[#F4F5F7]/10'}`}
              >
                {task.isEpic && (
                  <div className="absolute left-0 w-1 h-full bg-[#6554C0] opacity-0 group-hover:opacity-100 transition-opacity" />
                )}
                
                <div className="w-[240px] flex items-center gap-3 pr-4 overflow-hidden">
                   <div className="flex items-center gap-1 shrink-0">
                      {task.isEpic ? (
                        <button 
                           onClick={(e) => { e.stopPropagation(); toggleEpic(task.id); }}
                           className="p-1 hover:bg-[#EBECF0] rounded transition-transform"
                        >
                           {expandedEpics.has(task.id) ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        </button>
                      ) : (
                        <div className="w-6" />
                      )}
                      <div className={`w-5 h-5 rounded-[3px] flex items-center justify-center shrink-0 ${task.isEpic ? 'bg-[#6554C0]' : 'bg-[#4C9AFF]'}`}>
                         {task.isEpic ? <Zap size={10} className="text-white" fill="white" /> : <Layout size={10} className="text-white" fill="white" />}
                      </div>
                   </div>
                   <span 
                      onClick={() => openDetail(task.id)}
                      className={`text-[13px] truncate hover:text-[#0052CC] hover:underline transition-all ${task.isEpic ? 'font-bold text-[#172B4D]' : 'font-medium text-[#42526E] ml-2'}`}
                   >
                      {task.title}
                   </span>
                </div>

                <div className="w-[100px] flex items-center gap-2">
                   {task.assignee ? (
                     <div className="w-6 h-6 rounded-full bg-[#00A3BF] flex items-center justify-center text-[9px] font-black text-white uppercase border-2 border-white shadow-sm" title={task.assignee.name}>
                        {task.assignee.name.charAt(0)}
                     </div>
                   ) : (
                     <div className="w-6 h-6 rounded-full border-2 border-dashed border-[#DFE1E6] flex items-center justify-center text-[#A5ADBA]"><Users size={10} /></div>
                   )}
                </div>

                <div className="flex-1 flex items-center">
                   <span 
                      className="px-2 py-0.5 rounded-[3px] text-[9px] font-black uppercase tracking-tighter"
                      style={{ 
                         backgroundColor: `${STATUS_COLORS[task.status?.toUpperCase() || 'TODO']}15`,
                         color: STATUS_COLORS[task.status?.toUpperCase() || 'TODO'],
                         border: `1px solid ${STATUS_COLORS[task.status?.toUpperCase() || 'TODO']}30`
                      }}
                   >
                      {task.status || 'To Do'}
                   </span>
                </div>

                <div className="opacity-0 group-hover:opacity-100 transition-opacity ml-2">
                   <button 
                      onClick={(e) => { e.stopPropagation(); setCreateType('TASK'); setCreateParentId(task.isEpic ? task.id : null); setIsCreateModalOpen(true); }}
                      className="p-1.5 hover:bg-[#EBECF0] rounded text-[#0052CC]"
                      title="Add child task"
                   >
                      <Plus size={14} />
                   </button>
                </div>
              </div>
            ))}
            
            <button
              onClick={() => { setCreateType('TASK'); setCreateParentId(null); setIsCreateModalOpen(true); }}
              className="w-full h-14 flex items-center px-10 text-[#0052CC] hover:bg-[#DEEBFF] text-[13px] font-bold transition-all group border-b border-[#F4F5F7]"
            >
              <Plus size={18} className="mr-3 group-hover:rotate-90 transition-transform" /> Create task
            </button>
          </div>
        </div>

        {/* Timeline Visualization */}
        <div className="flex-1 flex flex-col overflow-hidden relative bg-[#FAFBFC]">
          {/* Timeline Months Ruler */}
          <div className="h-12 border-b border-[#DFE1E6] bg-white flex shrink-0 sticky top-0 z-10 shadow-sm">
            {timelineMonths.map((m, i) => (
              <div key={i} className="w-[300px] border-r border-[#DFE1E6]/40 flex flex-col justify-center px-6 shrink-0">
                <span className="text-[11px] font-black text-[#172B4D] uppercase tracking-widest leading-none">{months[m.getMonth()]}</span>
                <span className="text-[9px] font-bold text-[#5E6C84] mt-1.5">{m.getFullYear()}</span>
              </div>
            ))}
          </div>

          {/* Timeline Scrollable Grid */}
          <div className="flex-1 overflow-x-auto overflow-y-auto custom-scrollbar-wide" ref={timelineRef}>
            <div className="min-w-full relative" style={{ width: `${6 * 300}px` }}>
              {/* Vertical Grid Lines - Lighter */}
              <div className="absolute inset-y-0 left-0 right-0 flex pointer-events-none h-full">
                {timelineMonths.map((_, i) => (
                  <div key={i} className="w-[300px] border-r border-[#F4F5F7] h-full shrink-0" />
                ))}
              </div>

              {/* Task Bars */}
              <div className="relative z-10 pt-0">
                {groupedTasks.map((task: any) => {
                  const pos = getTaskPosition(task);
                  const color = STATUS_COLORS[task.status?.toUpperCase() || 'TODO'];
                  
                  return (
                    <div key={`${task.id}-${task.isChild ? 'child' : 'epic'}-bar`} className="h-14 flex items-center relative group">
                      <div className="absolute inset-x-0 h-full bg-[#0052CC]/5 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none" />
                      <div
                        onClick={() => openDetail(task.id)}
                        className="h-8 rounded-full absolute flex items-center px-4 cursor-pointer transition-all shadow-sm hover:shadow-xl hover:scale-[1.02] active:scale-[0.98] group/bar overflow-hidden"
                        style={{ 
                           left: `${pos.left}px`, 
                           width: `${pos.width}px`,
                           backgroundColor: task.isEpic ? `${color}E0` : color,
                           border: `2px solid ${task.isEpic ? '#ffffff40' : 'transparent'}`,
                        }}
                      >
                        {/* Status Progress Sub-bar */}
                        <div 
                           className="h-full absolute left-0 top-0 opacity-20 bg-black/10 transition-all duration-1000" 
                           style={{ width: task.status === 'DONE' ? '100%' : task.status === 'IN PROGRESS' ? '50%' : '0%' }} 
                        />
                        
                        <div className="flex items-center gap-2 w-full relative z-10">
                           {task.assignee && (
                             <div className="w-5 h-5 rounded-full bg-white/20 flex items-center justify-center text-[8px] font-black text-white uppercase shrink-0 ring-1 ring-white/30">
                                {task.assignee.name.charAt(0)}
                             </div>
                           )}
                           <span className="text-[10px] text-white font-black truncate drop-shadow-sm">{task.title}</span>
                           {task.status === 'DONE' && <CheckCircle size={10} className="text-white shrink-0" />}
                        </div>

                        {/* Tooltip on Hover */}
                        <div className="absolute opacity-0 group-hover/bar:opacity-100 bottom-full left-1/2 -translate-x-1/2 mb-3 bg-[#172B4D] text-white p-3 rounded-lg shadow-2xl z-[100] pointer-events-none transition-all duration-200 min-w-[200px] border border-white/10 scale-90 group-hover/bar:scale-100 origin-bottom">
                           <div className="flex items-center gap-2 mb-2">
                              <div className={`w-3 h-3 rounded-full ${task.isEpic ? 'bg-[#6554C0]' : 'bg-[#4C9AFF]'}`} />
                              <span className="text-[11px] font-bold uppercase tracking-widest opacity-70">{task.issueType}</span>
                           </div>
                           <p className="text-[13px] font-bold mb-2 leading-tight">{task.title}</p>
                           <div className="flex flex-col gap-1.5 pt-2 border-t border-white/10">
                              <div className="flex items-center justify-between text-[10px]">
                                 <span className="opacity-60">Status:</span>
                                 <span className="font-bold" style={{ color }}>{task.status}</span>
                              </div>
                              <div className="flex items-center justify-between text-[10px]">
                                 <span className="opacity-60">Assignee:</span>
                                 <span className="font-bold">{task.assignee?.name || 'Unassigned'}</span>
                              </div>
                              <div className="flex items-center justify-between text-[10px]">
                                 <span className="opacity-60">Due:</span>
                                 <span className="font-bold">{task.dueDate || 'No date'}</span>
                              </div>
                           </div>
                           <div className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-3 h-3 bg-[#172B4D] rotate-45" />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

               {/* Today Marker - Subtle */}
               {(() => {
                const today = new Date();
                const startOfTimeline = timelineMonths[0];
                const monthDiff = (today.getFullYear() - startOfTimeline.getFullYear()) * 12 + (today.getMonth() - startOfTimeline.getMonth());
                const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
                const dayOffset = (today.getDate() / daysInMonth) * 300;
                const totalLeft = (monthDiff * 300) + dayOffset;
                
                if (totalLeft < 0 || totalLeft > 6 * 300) return null;

                return (
                  <div className="absolute inset-y-0 w-px bg-[#FF5630] z-20 pointer-events-none opacity-50" style={{ left: `${totalLeft}px` }}>
                    <div className="absolute top-0 -left-1/2 -translate-x-[45%] bg-[#FF5630] text-white text-[8px] font-black px-1.5 py-0.5 rounded-b shadow-md">TODAY</div>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      </div>

      <CreateIssueModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        projectId={Number(id)}
        initialStatus="To Do"
        initialIssueType={createType}
        initialParentId={createParentId}
        onSuccess={(task, shouldView) => {
          fetchData();
          if (shouldView) {
            setActiveTaskId(task.id);
            setIsDetailModalOpen(true);
          }
        }}
      />

      {isDetailModalOpen && activeTaskId && (
        <TaskDetailModal
          taskId={activeTaskId}
          projectId={Number(id)}
          isOpen={isDetailModalOpen}
          onClose={() => setIsDetailModalOpen(false)}
          onUpdate={fetchData}
          onDelete={fetchData}
        />
      )}
    </div>
  );
};

export default RoadmapPage;
