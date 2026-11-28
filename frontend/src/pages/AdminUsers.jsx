import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { adminAPI } from '@/services/api';
import { Shield, ShieldAlert, Trash2, Loader, Mail, MessageSquare } from 'lucide-react';

const AdminUsers = () => {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchUsers();
  }, []);

  const fetchUsers = async () => {
    try {
      const res = await adminAPI.getUsers(1, 100);
      if (res.success) {
        setUsers(res.data.users);
      }
    } catch (error) {
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  const handleRoleChange = async (id, currentRole) => {
    const newRole = currentRole === 'admin' ? 'user' : 'admin';
    if (!window.confirm(`Bạn có chắc muốn cấp quyền ${newRole} cho người dùng này?`)) return;
    
    try {
      const res = await adminAPI.changeUserRole(id, newRole);
      if (res.success) {
        setUsers(users.map(u => u.id === id ? { ...u, role: newRole } : u));
      } else {
        alert(res.message);
      }
    } catch (error) {
      alert('Có lỗi xảy ra');
    }
  };

  const handlePlanChange = async (id, newPlan) => {
    try {
      const res = await adminAPI.changeUserPlan(id, newPlan);
      if (res.success) {
        setUsers(users.map(u => u.id === id ? { 
          ...u, 
          plan: newPlan, 
          subscriptionExpires: res.data?.user?.subscriptionExpires 
        } : u));
      } else {
        alert(res.message || 'Lỗi khi cập nhật gói cước');
      }
    } catch (error) {
      alert('Có lỗi xảy ra khi cập nhật gói cước');
    }
  };

  const getPlanBadge = (plan) => {
    switch (plan?.toLowerCase()) {
      case 'premium':
        return {
          label: 'Gói Premium',
          className: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30 shadow-sm shadow-cyan-500/10'
        };
      case 'business':
        return {
          label: 'Gói Business',
          className: 'text-purple-400 bg-purple-500/10 border-purple-500/30 shadow-sm shadow-purple-500/10'
        };
      case 'api':
      case 'platform-api':
        return {
          label: 'Platform API',
          className: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30 shadow-sm shadow-emerald-500/10'
        };
      case 'free':
      default:
        return {
          label: 'Gói Free',
          className: 'text-gray-400 bg-white/10 border-white/10'
        };
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Cảnh báo: Hành động này không thể hoàn tác. Bạn chắc chắn muốn xóa tài khoản này?')) return;
    try {
      const res = await adminAPI.deleteUser(id);
      if (res.success) {
        setUsers(users.filter(u => u.id !== id));
      } else {
        alert(res.message);
      }
    } catch (error) {
      alert('Có lỗi xảy ra');
    }
  };

  if (loading) return <div className="text-white text-center py-20"><Loader className="w-8 h-8 animate-spin mx-auto" /></div>;

  return (
    <div>
      <h1 className="text-3xl font-bold text-white mb-8">Quản lý Người dùng</h1>
      
      <div className="bg-white/5 border border-white/10 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-white/5 backdrop-blur-md text-gray-400 text-sm border-b border-white/10">
                <th className="p-4 font-medium">Người dùng</th>
                <th className="p-4 font-medium">Email</th>
                <th className="p-4 font-medium">Quyền</th>
                <th className="p-4 font-medium">Gói dịch vụ</th>
                <th className="p-4 font-medium">Đăng nhập từ</th>
                <th className="p-4 font-medium text-right">Hành động</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {users.map(user => (
                <tr key={user.id} className="hover:bg-white/10/20 transition-colors">
                  <td className="p-4 flex items-center gap-3">
                    <img 
                      src={user.avatar || `https://ui-avatars.com/api/?name=${user.name}&background=0D8ABC&color=fff`} 
                      alt="" 
                      className="w-10 h-10 rounded-full bg-white/10" 
                    />
                    <span className="text-white font-medium">{user.name}</span>
                  </td>
                  <td className="p-4 text-gray-400">{user.email}</td>
                  <td className="p-4">
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                      user.role === 'admin' ? 'bg-purple-500/10 text-purple-400 border border-purple-500/20' : 'bg-white/10 text-gray-400 border border-white/10'
                    }`}>
                      {user.role === 'admin' ? 'Admin' : 'User'}
                    </span>
                  </td>
                  <td className="p-4">
                    <div className="relative inline-block">
                      <select
                        value={user.plan || 'free'}
                        onChange={(e) => handlePlanChange(user.id, e.target.value)}
                        className={`appearance-none inline-flex items-center pl-2.5 pr-6 py-1 rounded-full text-xs font-semibold border cursor-pointer focus:outline-none transition-all ${
                          getPlanBadge(user.plan).className
                        }`}
                        title="Bấm để thay đổi gói cước của người dùng"
                      >
                        <option value="free" className="bg-slate-900 text-gray-300">Gói Free</option>
                        <option value="premium" className="bg-slate-900 text-cyan-400">Gói Premium</option>
                        <option value="business" className="bg-slate-900 text-purple-400">Gói Business</option>
                        <option value="api" className="bg-slate-900 text-emerald-400">Platform API</option>
                      </select>
                      <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-2 opacity-60">
                        <svg className="w-3 h-3 fill-current" viewBox="0 0 20 20">
                          <path d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" />
                        </svg>
                      </div>
                    </div>
                    {user.subscriptionExpires && user.plan && user.plan !== 'free' && (
                      <div className="text-[11px] text-gray-400 mt-1 pl-0.5">
                        HSD: {new Date(user.subscriptionExpires).toLocaleDateString('vi-VN')}
                      </div>
                    )}
                  </td>
                  <td className="p-4 text-gray-400 text-sm">
                    {user.googleId ? 'Google' : user.facebookId ? 'Facebook' : 'Mặc định (Email)'}
                  </td>
                  <td className="p-4 text-right">
                    <div className="flex justify-end gap-2">
                      <Link 
                        to={`/admin/chats?userId=${user.id}`}
                        className="p-2 bg-white/10 hover:bg-purple-500/20 text-gray-400 hover:text-purple-400 rounded-lg transition-colors"
                        title="Xem lịch sử tin nhắn AI"
                      >
                        <MessageSquare className="w-4 h-4" />
                      </Link>
                      <button 
                        onClick={() => handleRoleChange(user.id, user.role)}
                        className="p-2 bg-white/10 hover:bg-cyan-500/20 text-gray-400 hover:text-cyan-400 rounded-lg transition-colors"
                        title={user.role === 'admin' ? "Hạ xuống User" : "Nâng lên Admin"}
                      >
                        {user.role === 'admin' ? <Shield className="w-4 h-4" /> : <ShieldAlert className="w-4 h-4" />}
                      </button>
                      <button 
                        onClick={() => handleDelete(user.id)}
                        className="p-2 bg-white/10 hover:bg-red-500/20 text-gray-400 hover:text-red-400 rounded-lg transition-colors"
                        title="Xóa tài khoản"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default AdminUsers;
