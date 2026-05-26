import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, Layout, Calendar, AlertCircle, CheckCircle2, Clock } from 'lucide-react';
import api from '../services/api';
import type { Task } from '../types';
import { useAuth } from '../context/AuthContext';
import TaskDetailModal from '../components/TaskDetailModal';

const MyTasks = () => {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTaskId, setActiveTaskId] = useState<number | null>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [searchParams] = useSearchParams();
  const { user } = useAuth();

  const statusFilter = searchParams.get('status');
  const typeFilter = searchParams.get('filter');
  const issueTypeFilter = searchParams.get('issueType');

  useEffect(() => {
    fetchMyTasks();
  }, [user]);

  const fetchMyTasks = async () => {
    if (!user) return;
    try {
      const { data } = await api.get(`/tasks?assigneeId=${user.id}`);
      setTasks(data);
    } catch (error) {
      console.error("Error fetching my tasks", error);
    } finally {
      setLoading(false);
    }
  };

  const filteredTasks = tasks.filter(task => {
    const matchesSearch = task.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
                         task.project?.name.toLowerCase().includes(searchQuery.toLowerCase());
    
    if (!matchesSearch) return false;
    
    // Default view filters out Done and other statuses, keeping only To Do, In Progress, and UAT
    if (!statusFilter && !typeFilter && !issueTypeFilter) {
      const s = (task.status || 'TODO').toUpperCase().replace(/_/g, ' ').trim();
      const allowedStatuses = ['TODO', 'TO DO', 'IN PROGRESS', 'UAT'];
      if (!allowedStatuses.includes(s)) return false;
    }
    
    // Case-insensitive status filter
    if (statusFilter && task.status?.toUpperCase() !== statusFilter.toUpperCase()) return false;
    
    if (typeFilter === 'overdue') {
      const isOverdue = task.dueDate && new Date(task.dueDate).setHours(0,0,0,0) < new Date().setHours(0,0,0,0) && task.status?.toUpperCase() !== 'DONE';
      if (!isOverdue) return false;
    }

    if (issueTypeFilter && task.issueType?.toUpperCase() !== issueTypeFilter.toUpperCase()) return false;
    
    return true;
  });

  const getPageTitle = () => {
    if (statusFilter === 'DONE') return 'Completed Tasks';
    if (typeFilter === 'overdue') return 'Overdue Issues';
    if (issueTypeFilter === 'EPIC') return 'Open Epics';
    return 'Assigned to me';
  };

  const getPriorityColor = (priority?: string) => {
    switch (priority) {
      case 'HIGH': return 'text-[#DE350B] bg-[#FFEBE6]';
      case 'MEDIUM': return 'text-[#FF991F] bg-[#FFF0B3]';
      case 'LOW': return 'text-[#006644] bg-[#E3FCEF]';
      default: return 'text-[#42526E] bg-[#F4F5F7]';
    }
  };

  const getStatusIcon = (status?: string) => {
    const s = (status || '').toLowerCase().replace('_', ' ');
    if (s === 'done') return <CheckCircle2 size={14} className="text-[#006644]" />;
    if (s === 'in progress') return <Clock size={14} className="text-[#0052CC]" />;
    if (s === 'in review' || s === 'uat') return <Clock size={14} className="text-[#FF991F]" />;
    return <AlertCircle size={14} className="text-[#42526E]" />;
  };

  const formatStatus = (status?: string) => {
    if (!status) return 'To Do';
    // Convert enum-style (IN_PROGRESS) or already title-case (In Progress) to readable form
    return status
      .replace(/_/g, ' ')
      .toLowerCase()
      .replace(/\b\w/g, c => c.toUpperCase());
  };

  if (loading) return (
    <div className="flex items-center justify-center p-20">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#0052CC]"></div>
    </div>
  );

  return (
    <div className="content-container">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-8">
        <div className="space-y-1">
          <h1 className="section-title">{getPageTitle()}</h1>
          <p className="section-subtitle">
            {statusFilter === 'DONE' ? 'Your recently finished items.' : 
             typeFilter === 'overdue' ? 'Items past their target date.' : 
             issueTypeFilter === 'EPIC' ? 'High-level roadmap items in your projects.' :
             'All open tickets across all projects currently assigned to your node.'}
          </p>
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-[#5E6C84]" size={14} />
          <input 
            type="text" 
            placeholder="Search my tasks" 
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="bg-[#F4F5F7] border-2 border-transparent focus:bg-white focus:border-[#4C9AFF] rounded-[3px] py-1.5 pl-9 pr-4 text-sm w-full md:w-64 outline-none transition-all" 
          />
        </div>
      </div>

      <div className="bg-white border border-[#DFE1E6] rounded-[3px] overflow-hidden">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-[#F4F5F7] border-b border-[#DFE1E6]">
              <th className="px-4 py-3 text-[11px] font-bold text-[#5E6C84] uppercase tracking-wider w-20">Type</th>
              <th className="px-4 py-3 text-[11px] font-bold text-[#5E6C84] uppercase tracking-wider w-32">Key</th>
              <th className="px-4 py-3 text-[11px] font-bold text-[#5E6C84] uppercase tracking-wider">Summary</th>
              <th className="px-4 py-3 text-[11px] font-bold text-[#5E6C84] uppercase tracking-wider w-40">Project</th>
              <th className="px-4 py-3 text-[11px] font-bold text-[#5E6C84] uppercase tracking-wider w-32">Priority</th>
              <th className="px-4 py-3 text-[11px] font-bold text-[#5E6C84] uppercase tracking-wider w-32">Status</th>
              <th className="px-4 py-3 text-[11px] font-bold text-[#5E6C84] uppercase tracking-wider w-32">Due Date</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#DFE1E6]">
            {filteredTasks.map((task) => (
              <tr 
                key={task.id} 
                className="hover:bg-[#F4F5F7] transition-colors group cursor-pointer" 
                onClick={() => {
                  setActiveTaskId(task.id);
                  setIsDetailModalOpen(true);
                }}
              >
                <td className="px-4 py-3">
                  <div className={`w-6 h-6 rounded flex items-center justify-center ${task.issueType === 'STORY' ? 'bg-[#36B37E]' : 'bg-[#0052CC]'}`}>
                    <Layout size={12} className="text-white" />
                  </div>
                </td>
                <td className="px-4 py-3">
                  <span className="text-[13px] font-medium text-[#5E6C84]">FT-{task.id}</span>
                </td>
                <td className="px-4 py-3">
                  <span className="text-[13px] font-medium text-[#0052CC] hover:underline transition-colors">
                    {task.title}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <Link 
                    to={`/dashboard/project/${task.project?.id || task.projectId}`} 
                    className="text-[13px] text-[#42526E] hover:text-[#0052CC] hover:underline transition-colors"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {task.project?.name || 'Unknown Project'}
                  </Link>
                </td>
                <td className="px-4 py-3">
                  <span className={`px-2 py-0.5 rounded-[3px] text-[11px] font-bold uppercase tracking-wider ${getPriorityColor(task.priority)}`}>
                    {task.priority || 'MEDIUM'}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    {getStatusIcon(task.status)}
                    <span className="text-[13px] font-semibold text-[#42526E]">{formatStatus(task.status)}</span>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-1.5 text-[12px] text-[#5E6C84]">
                    <Calendar size={14} />
                    {task.dueDate ? new Date(task.dueDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '--'}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {filteredTasks.length === 0 && (
          <div className="py-20 text-center flex flex-col items-center">
            <CheckCircle2 size={48} className="text-[#36B37E] mb-4 opacity-20" />
            <h3 className="text-lg font-bold text-[#172B4D]">All Clear</h3>
            <p className="text-sm text-[#5E6C84] mt-1">No tasks assigned to your node in this segment.</p>
          </div>
        )}
      </div>

      {isDetailModalOpen && activeTaskId && (
        <TaskDetailModal 
          taskId={activeTaskId} 
          projectId={tasks.find(t => t.id === activeTaskId)?.project?.id || 0}
          isOpen={isDetailModalOpen} 
          onClose={() => setIsDetailModalOpen(false)}
          onUpdate={fetchMyTasks} 
          onDelete={fetchMyTasks}
        />
      )}
    </div>
  );
};

export default MyTasks;
