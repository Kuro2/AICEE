import React, { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { adminAPI, authAPI } from '@/services/api';
import {
  Shield,
  ShieldAlert,
  Trash2,
  Loader,
  MessageSquare,
  Search,
  Users,
  Crown,
  Cpu,
  RefreshCw,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';

const PLAN_FILTER_TABS = [
  { id: 'all', label: 'Tất cả' },
  { id: 'paid', label: 'Tài khoản tính phí' },
  { id: 'free', label: 'Free' },
  { id: 'premium', label: 'Premium' },
  { id: 'business', label: 'Business' },
  { id: 'platform-api', label: 'Platform API' }
];

const AdminUsers = () => {
  const [users, setUsers] = useState([]);
  const [summary, setSummary] = useState(null);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 20, totalPages: 1 });
  const [planFilter, setPlanFilter] = useState('all');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const navigate = useNavigate();

  // Debounce tu khoa tim kiem
  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1);
      setSearchQuery(searchInput.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminAPI.getUsers({
        page,
        limit: 20,
        plan: planFilter,
        search: searchQuery
      });
      if (res.success) {
        setUsers(res.data.users || []);
        setSummary(res.data.summary || null);
        setPagination(res.data.pagination || { total: 0, page: 1, limit: 20, totalPages: 1 });
      } else {
        setError(res.message || 'Không thể tải danh sách người dùng');
      }
    } catch (err) {
      console.error(err);
      if (err?.status === 401 || err?.status === 403) {
        authAPI.logout();
        navigate('/login', { replace: true });
        return;
      }
      setError(err?.message || 'Lỗi kết nối máy chủ khi tải người dùng');
    } finally {
      setLoading(false);
    }
  }, [page, planFilter, searchQuery, navigate]);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const handleRoleChange = async (id, currentRole) => {
    const newRole = currentRole === 'admin' ? 'user' : 'admin';
    if (!window.confirm(`Bạn có chắc muốn cấp quyền ${newRole} cho người dùng này?`)) return;

    try {
      const res = await adminAPI.changeUserRole(id, newRole);
      if (res.success) {
        setUsers(prev => prev.map(u => (u.id === id ? { ...u, role: newRole } : u)));
      } else {
        alert(res.message);
      }
    } catch (err) {
      alert(err?.message || 'Có lỗi xảy ra');
    }
  };

  const handlePlanChange = async (id, newPlan) => {
    try {
      const res = await adminAPI.changeUserPlan(id, newPlan);
      if (res.success) {
        fetchUsers();
      } else {
        alert(res.message || 'Lỗi khi cập nhật gói cước');
      }
    } catch (err) {
      alert(err?.message || 'Có lỗi xảy ra khi cập nhật gói cước');
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Cảnh báo: Hành động này không thể hoàn tác. Bạn chắc chắn muốn xóa tài khoản này?')) return;
    try {
      const res = await adminAPI.deleteUser(id);
      if (res.success) {
        fetchUsers();
      } else {
        alert(res.message);
      }
    } catch (err) {
      alert(err?.message || 'Có lỗi xảy ra');
    }
  };

  const getPlanBadge = (plan) => {
    switch ((plan || 'free').toLowerCase()) {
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

  const formatQuotaText = (user) => {
    const p = (user.plan || 'free').toLowerCase();
    const used = user.usedCount ?? user.scanCount ?? 0;
    if (p === 'free') return `${used} / ${user.limit ?? 3} trọn đời`;
    if (p === 'premium' || p === 'business') return `${used} / ${user.limit ?? (p === 'premium' ? 10 : 20)} hôm nay`;
    return `${used} lượt (Không GH)`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-white">Quản lý Người dùng & Tài khoản Trả phí</h1>
          <p className="text-sm text-gray-400 mt-1">
            Theo dõi phân hạng gói cước, hạn mức lượt quét và mức tiêu thụ token AI theo từng tài khoản.
          </p>
        </div>
        <button
          onClick={fetchUsers}
          className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-semibold flex items-center gap-2 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Làm mới
        </button>
      </div>

      {/* Summary Cards: Free vs Paid */}
      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-5 rounded-2xl bg-white/[0.03] border border-white/10 flex items-center justify-between">
            <div>
              <span className="text-xs text-gray-400">Tổng tài khoản</span>
              <div className="text-2xl font-extrabold text-white font-mono mt-1">{summary.totalAll}</div>
              <span className="text-[11px] text-gray-400">Toàn hệ thống</span>
            </div>
            <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-cyan-400">
              <Users className="w-5 h-5" />
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-gradient-to-r from-purple-500/10 to-cyan-500/10 border border-purple-500/30 flex items-center justify-between">
            <div>
              <span className="text-xs text-purple-300 font-semibold">Tài khoản đăng ký gói (Paid)</span>
              <div className="text-2xl font-extrabold text-white font-mono mt-1">{summary.paidCount}</div>
              <span className="text-[11px] text-gray-300">
                Premium: {summary.byPlan?.premium || 0} · Business: {summary.byPlan?.business || 0}/{summary.businessSeatsLimit || 50} · API: {summary.byPlan?.api || 0}
              </span>
            </div>
            <div className="p-3 rounded-xl bg-purple-500/20 border border-purple-500/30 text-purple-300">
              <Crown className="w-5 h-5" />
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-white/[0.03] border border-white/10 flex items-center justify-between">
            <div>
              <span className="text-xs text-gray-400">Tài khoản Free</span>
              <div className="text-2xl font-extrabold text-gray-200 font-mono mt-1">{summary.freeCount}</div>
              <span className="text-[11px] text-gray-400">Hạn mức 3 lượt miễn phí trọn đời</span>
            </div>
            <div className="p-3 rounded-xl bg-white/5 border border-white/10 text-gray-400">
              <Cpu className="w-5 h-5" />
            </div>
          </div>
        </div>
      )}

      {/* Search & Plan Filters */}
      <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between bg-white/[0.03] border border-white/10 rounded-2xl p-4">
        <div className="flex flex-wrap gap-2">
          {PLAN_FILTER_TABS.map(tab => (
            <button
              key={tab.id}
              onClick={() => {
                setPlanFilter(tab.id);
                setPage(1);
              }}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all border ${
                planFilter === tab.id
                  ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                  : 'bg-white/5 text-gray-400 border-white/10 hover:text-white hover:bg-white/10'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative min-w-[260px]">
          <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Tìm theo tên hoặc email..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-black/40 border border-white/10 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-cyan-500/50"
          />
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/30 text-red-300 text-sm flex items-center justify-between">
          <span>{error}</span>
          <button onClick={fetchUsers} className="underline font-semibold">Thử lại</button>
        </div>
      )}

      <div className="bg-white/5 border border-white/10 rounded-2xl overflow-hidden">
        {loading ? (
          <div className="text-white text-center py-16">
            <Loader className="w-8 h-8 animate-spin mx-auto text-cyan-400" />
          </div>
        ) : users.length === 0 ? (
          <div className="text-gray-400 text-center py-16 text-sm">
            Không tìm thấy tài khoản nào khớp điều kiện lọc.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-white/5 backdrop-blur-md text-gray-400 text-xs uppercase tracking-wider border-b border-white/10">
                  <th className="p-4 font-medium">Người dùng</th>
                  <th className="p-4 font-medium">Quyền</th>
                  <th className="p-4 font-medium">Gói dịch vụ</th>
                  <th className="p-4 font-medium">Lượt quét & Token AI</th>
                  <th className="p-4 font-medium">Đăng nhập từ</th>
                  <th className="p-4 font-medium text-right">Hành động</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {users.map(user => {
                  const normalizedSelectPlan = user.plan === 'api' ? 'platform-api' : (user.plan || 'free');
                  return (
                    <tr key={user.id} className="hover:bg-white/[0.03] transition-colors">
                      <td className="p-4">
                        <div className="flex items-center gap-3">
                          <img
                            src={user.avatar || `https://ui-avatars.com/api/?name=${encodeURIComponent(user.name || 'U')}&background=0D8ABC&color=fff`}
                            alt=""
                            className="w-10 h-10 rounded-full bg-white/10 shrink-0"
                          />
                          <div>
                            <div className="text-white font-medium">{user.name}</div>
                            <div className="text-xs text-gray-400">{user.email}</div>
                          </div>
                        </div>
                      </td>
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
                            value={normalizedSelectPlan}
                            onChange={(e) => handlePlanChange(user.id, e.target.value)}
                            className={`appearance-none inline-flex items-center pl-2.5 pr-6 py-1 rounded-full text-xs font-semibold border cursor-pointer focus:outline-none transition-all ${
                              getPlanBadge(user.plan).className
                            }`}
                            title="Bấm để thay đổi gói cước của người dùng"
                          >
                            <option value="free" className="bg-slate-900 text-gray-300">Gói Free</option>
                            <option value="premium" className="bg-slate-900 text-cyan-400">Gói Premium</option>
                            <option value="business" className="bg-slate-900 text-purple-400">Gói Business</option>
                            <option value="platform-api" className="bg-slate-900 text-emerald-400">Platform API</option>
                          </select>
                          <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-2 opacity-60">
                            <svg className="w-3 h-3 fill-current" viewBox="0 0 20 20">
                              <path d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" />
                            </svg>
                          </div>
                        </div>
                        {user.subscriptionExpires && user.plan && user.plan !== 'free' && (
                          <div className={`text-[11px] mt-1 pl-0.5 ${user.isExpired ? 'text-amber-400 font-semibold' : 'text-gray-400'}`}>
                            {user.isExpired ? 'Hết hạn: ' : 'HSD: '}
                            {new Date(user.subscriptionExpires).toLocaleDateString('vi-VN')}
                          </div>
                        )}
                      </td>
                      <td className="p-4 text-xs">
                        <div className="text-cyan-300 font-semibold font-mono">{formatQuotaText(user)}</div>
                        <div className="text-[11px] text-gray-400 mt-0.5 font-mono">
                          {(user.totalTokensUsed || 0).toLocaleString('vi-VN')} tok · ~{(user.totalEstimatedCostVnd || 0).toLocaleString('vi-VN')} đ
                        </div>
                      </td>
                      <td className="p-4 text-gray-400 text-sm">
                        {user.googleId ? 'Google' : user.facebookId ? 'Facebook' : 'Email'}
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
                            title={user.role === 'admin' ? 'Hạ xuống User' : 'Nâng lên Admin'}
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
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Pagination */}
      {pagination.totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-gray-400 pt-2">
          <span>
            Hiển thị trang <strong className="text-white">{pagination.page}</strong> / {pagination.totalPages} ({pagination.total} tài khoản)
          </span>
          <div className="flex items-center gap-2">
            <button
              disabled={page <= 1}
              onClick={() => setPage(p => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-gray-300 disabled:opacity-40 flex items-center gap-1"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Trước
            </button>
            <button
              disabled={page >= pagination.totalPages}
              onClick={() => setPage(p => Math.min(pagination.totalPages, p + 1))}
              className="px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-gray-300 disabled:opacity-40 flex items-center gap-1"
            >
              Sau <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminUsers;
