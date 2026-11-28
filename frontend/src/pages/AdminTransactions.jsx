import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { adminAPI } from '@/services/api';
import { 
  CreditCard, 
  Search, 
  CheckCircle2, 
  Clock, 
  XCircle, 
  DollarSign, 
  Copy, 
  Check, 
  Loader, 
  RefreshCw, 
  Filter, 
  ArrowUpDown, 
  MessageSquare,
  Building,
  User,
  ShieldCheck,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';

const AdminTransactions = () => {
  const [transactions, setTransactions] = useState([]);
  const [stats, setStats] = useState({ totalRevenue: 0, paidCount: 0, totalOrders: 0 });
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [statusFilter, setStatusFilter] = useState('all');
  const [planFilter, setPlanFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [copiedCode, setCopiedCode] = useState(null);

  useEffect(() => {
    fetchTransactions();
  }, [page, statusFilter, planFilter]);

  const fetchTransactions = async () => {
    setLoading(true);
    try {
      const res = await adminAPI.getTransactions({
        page,
        limit: 15,
        status: statusFilter,
        plan: planFilter,
        search
      });
      if (res.success && res.data) {
        setTransactions(res.data.transactions || []);
        if (res.data.stats) setStats(res.data.stats);
        if (res.data.pagination) setTotalPages(res.data.pagination.totalPages || 1);
      }
    } catch (error) {
      console.error('Lỗi tải danh sách giao dịch:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    fetchTransactions();
  };

  const copyToClipboard = (text) => {
    navigator.clipboard.writeText(text);
    setCopiedCode(text);
    setTimeout(() => setCopiedCode(null), 2000);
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

  const getStatusBadge = (status) => {
    switch (status) {
      case 'paid':
        return {
          label: 'Đã chuyển khoản',
          icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />,
          className: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
        };
      case 'pending':
        return {
          label: 'Chờ thanh toán',
          icon: <Clock className="w-3.5 h-3.5 text-yellow-400" />,
          className: 'bg-yellow-500/10 text-yellow-400 border-yellow-500/30'
        };
      case 'cancelled':
      case 'expired':
        return {
          label: 'Đã hủy / Hết hạn',
          icon: <XCircle className="w-3.5 h-3.5 text-gray-400" />,
          className: 'bg-white/5 text-gray-400 border-white/10'
        };
      default:
        return {
          label: status,
          icon: null,
          className: 'bg-white/10 text-gray-300 border-white/10'
        };
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center space-x-2 text-xs font-semibold text-emerald-400 mb-1">
            <CreditCard className="w-4 h-4" />
            <span className="uppercase tracking-wider">Lịch sử & Doanh thu SePay</span>
          </div>
          <h1 className="text-3xl font-extrabold text-white tracking-tight">
            Người Dùng Đã Chuyển Khoản
          </h1>
          <p className="text-gray-400 text-sm mt-1">
            Theo dõi chi tiết các đơn hàng, người dùng thanh toán qua tài khoản ngân hàng TPBank / SePay.
          </p>
        </div>
        <button
          onClick={() => { setPage(1); fetchTransactions(); }}
          className="flex items-center space-x-2 px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 text-gray-300 hover:text-white rounded-xl transition text-sm font-semibold w-fit"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>Làm mới</span>
        </button>
      </div>

      {/* Stats Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl bg-gradient-to-br from-emerald-500/10 to-teal-500/5 border border-emerald-500/30 backdrop-blur-xl">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-gray-400 uppercase tracking-wider">Tổng Doanh Thu Đã Nhận</span>
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 flex items-center justify-center text-emerald-400">
              <DollarSign className="w-5 h-5" />
            </div>
          </div>
          <div className="text-2xl font-black text-white mt-2">
            {(stats.totalRevenue || 0).toLocaleString('vi-VN')} đ
          </div>
          <div className="text-xs text-emerald-400 mt-1 flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Thực nhận qua cổng SePay TPBank</span>
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-gradient-to-br from-cyan-500/10 to-blue-500/5 border border-cyan-500/30 backdrop-blur-xl">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-gray-400 uppercase tracking-wider">Đơn Đã Chuyển Khoản</span>
            <div className="w-10 h-10 rounded-xl bg-cyan-500/20 flex items-center justify-center text-cyan-400">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          </div>
          <div className="text-2xl font-black text-white mt-2">
            {stats.paidCount || 0} đơn
          </div>
          <div className="text-xs text-cyan-300 mt-1">
            Giao dịch kích hoạt gói thành công
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-gradient-to-br from-purple-500/10 to-indigo-500/5 border border-purple-500/30 backdrop-blur-xl">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-gray-400 uppercase tracking-wider">Tổng Đơn Khởi Tạo</span>
            <div className="w-10 h-10 rounded-xl bg-purple-500/20 flex items-center justify-center text-purple-400">
              <CreditCard className="w-5 h-5" />
            </div>
          </div>
          <div className="text-2xl font-black text-white mt-2">
            {stats.totalOrders || 0} đơn
          </div>
          <div className="text-xs text-gray-400 mt-1">
            Bao gồm cả đơn đang chờ & đã hoàn tất
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="p-4 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-md flex flex-col md:flex-row gap-4 items-center justify-between">
        <form onSubmit={handleSearchSubmit} className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Tìm theo tên, email, mã đơn..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-black/40 border border-white/10 rounded-xl pl-9 pr-4 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-cyan-500/50 transition"
          />
        </form>

        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
          {/* Status Tabs */}
          <div className="flex bg-black/40 p-1 rounded-xl border border-white/10 text-xs font-semibold">
            <button
              onClick={() => { setStatusFilter('all'); setPage(1); }}
              className={`px-3 py-1.5 rounded-lg transition ${
                statusFilter === 'all' ? 'bg-cyan-500 text-black font-bold shadow' : 'text-gray-400 hover:text-white'
              }`}
            >
              Tất cả
            </button>
            <button
              onClick={() => { setStatusFilter('paid'); setPage(1); }}
              className={`px-3 py-1.5 rounded-lg transition ${
                statusFilter === 'paid' ? 'bg-emerald-500 text-black font-bold shadow' : 'text-gray-400 hover:text-white'
              }`}
            >
              Đã chuyển khoản
            </button>
            <button
              onClick={() => { setStatusFilter('pending'); setPage(1); }}
              className={`px-3 py-1.5 rounded-lg transition ${
                statusFilter === 'pending' ? 'bg-yellow-500 text-black font-bold shadow' : 'text-gray-400 hover:text-white'
              }`}
            >
              Chờ thanh toán
            </button>
          </div>

          {/* Plan Selector */}
          <select
            value={planFilter}
            onChange={(e) => { setPlanFilter(e.target.value); setPage(1); }}
            className="bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs font-semibold text-gray-300 focus:outline-none focus:border-cyan-500/50"
          >
            <option value="all">Tất cả các gói</option>
            <option value="premium">Gói Premium</option>
            <option value="business">Gói Business</option>
            <option value="api">Platform API</option>
          </select>
        </div>
      </div>

      {/* Transactions Table */}
      <div className="bg-white/5 border border-white/10 rounded-2xl overflow-hidden backdrop-blur-xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-white/5 text-gray-400 text-xs uppercase tracking-wider border-b border-white/10">
                <th className="p-4 font-semibold">Người chuyển khoản</th>
                <th className="p-4 font-semibold">Mã đơn hàng</th>
                <th className="p-4 font-semibold">Gói đăng ký</th>
                <th className="p-4 font-semibold">Số tiền</th>
                <th className="p-4 font-semibold">Cổng / Tài khoản</th>
                <th className="p-4 font-semibold">Trạng thái</th>
                <th className="p-4 font-semibold">Thời gian</th>
                <th className="p-4 font-semibold text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 text-sm">
              {loading ? (
                <tr>
                  <td colSpan="8" className="p-12 text-center text-gray-400">
                    <Loader className="w-6 h-6 animate-spin mx-auto text-cyan-400 mb-2" />
                    <span>Đang tải danh sách chuyển khoản...</span>
                  </td>
                </tr>
              ) : transactions.length === 0 ? (
                <tr>
                  <td colSpan="8" className="p-12 text-center text-gray-400">
                    <div className="max-w-xs mx-auto">
                      <CreditCard className="w-10 h-10 mx-auto text-gray-600 mb-2" />
                      <p className="font-semibold text-gray-300">Không tìm thấy giao dịch nào</p>
                      <p className="text-xs text-gray-500 mt-1">Thử đổi bộ lọc hoặc tìm kiếm theo từ khóa khác.</p>
                    </div>
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => {
                  const statusInfo = getStatusBadge(tx.status);
                  const planInfo = getPlanBadge(tx.plan);
                  const userObj = tx.userId || {};

                  return (
                    <tr key={tx._id} className="hover:bg-white/5 transition-colors">
                      {/* Người dùng */}
                      <td className="p-4">
                        <div className="flex items-center gap-3">
                          <img
                            src={userObj.avatar || `https://ui-avatars.com/api/?name=${userObj.name || 'User'}&background=0D8ABC&color=fff`}
                            alt=""
                            className="w-9 h-9 rounded-full bg-white/10 border border-white/10"
                          />
                          <div>
                            <div className="font-semibold text-white">{userObj.name || 'Người dùng ẩn danh'}</div>
                            <div className="text-xs text-gray-400">{userObj.email || 'Chưa liên kết email'}</div>
                          </div>
                        </div>
                      </td>

                      {/* Mã đơn hàng */}
                      <td className="p-4">
                        <div className="flex items-center gap-1.5 font-mono text-xs">
                          <span className="font-bold text-cyan-300">{tx.orderCode}</span>
                          <button
                            onClick={() => copyToClipboard(tx.orderCode)}
                            className="text-gray-400 hover:text-white p-1 rounded transition"
                            title="Sao chép mã đơn"
                          >
                            {copiedCode === tx.orderCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                        {tx.transactionId && (
                          <div className="text-[11px] text-gray-500 font-mono mt-0.5">
                            Mã GD: {tx.transactionId}
                          </div>
                        )}
                      </td>

                      {/* Gói cước */}
                      <td className="p-4">
                        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${planInfo.className}`}>
                          {planInfo.label}
                        </span>
                        <div className="text-[11px] text-gray-500 mt-0.5">
                          {tx.billingCycle === 'yearly' ? 'Gói 1 năm' : 'Gói 1 tháng'}
                        </div>
                      </td>

                      {/* Số tiền */}
                      <td className="p-4 font-bold text-emerald-400 text-sm">
                        {(tx.amount || 0).toLocaleString('vi-VN')} đ
                      </td>

                      {/* Cổng / Tài khoản */}
                      <td className="p-4 text-xs text-gray-300">
                        <div className="font-semibold text-white">{tx.paymentGateway || 'SePay'}</div>
                        <div className="text-[11px] text-gray-400 mt-0.5">STK: {tx.accountNumber || '10005920328'}</div>
                      </td>

                      {/* Trạng thái */}
                      <td className="p-4">
                        <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold border ${statusInfo.className}`}>
                          {statusInfo.icon}
                          <span>{statusInfo.label}</span>
                        </span>
                      </td>

                      {/* Thời gian */}
                      <td className="p-4 text-xs text-gray-400">
                        <div>{new Date(tx.paidAt || tx.createdAt).toLocaleDateString('vi-VN')}</div>
                        <div className="text-[11px] text-gray-500">{new Date(tx.paidAt || tx.createdAt).toLocaleTimeString('vi-VN')}</div>
                      </td>

                      {/* Thao tác */}
                      <td className="p-4 text-right">
                        {userObj._id ? (
                          <Link
                            to={`/admin/chats?userId=${userObj._id}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-purple-500/20 text-gray-400 hover:text-purple-300 border border-white/10 hover:border-purple-500/30 transition text-xs font-medium"
                            title="Xem lịch sử trò chuyện AI của người này"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span>Chat</span>
                          </Link>
                        ) : (
                          <span className="text-xs text-gray-600">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        {totalPages > 1 && (
          <div className="p-4 border-t border-white/10 flex items-center justify-between text-xs text-gray-400">
            <div>
              Trang <span className="text-white font-semibold">{page}</span> / <span className="text-white font-semibold">{totalPages}</span>
            </div>
            <div className="flex items-center space-x-2">
              <button
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={page <= 1}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none border border-white/10 text-white flex items-center space-x-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Trước</span>
              </button>
              <button
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
                className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none border border-white/10 text-white flex items-center space-x-1"
              >
                <span>Sau</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default AdminTransactions;
