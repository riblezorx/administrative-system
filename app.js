(function () {
  const store = window.WuStore;
  const cfg = window.APP_CONFIG || {};
  const pageRoot = document.querySelector("#page-root");
  const loginScreen = document.querySelector("#login-screen");
  const appShell = document.querySelector("#app-shell");
  const modalRoot = document.querySelector("#modal-root");
  const toast = document.querySelector("#toast");
  const pageTitle = document.querySelector("#page-title");
  const pageKicker = document.querySelector("#page-kicker");
  const connectionPill = document.querySelector("#connection-pill");
  const sidebar = document.querySelector("#sidebar");
  const sidebarBackdrop = document.querySelector("#sidebar-backdrop");

  const days = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
  const pageMeta = {
    dashboard: ["Dashboard", "Ringkasan Hari Ini"],
    students: ["Database Siswa", "Data Siswa"],
    reports: ["Laporan Massal", "Rekap Bulanan"],
    schedule: ["Jadwal", "Atur Jadwal Siswa"],
    receipt: ["Kwitansi", "Pembayaran"],
    "new-student": ["Siswa Baru", "Tambah Siswa"],
    "new-group": ["Input Kelompok", "Tambah Kelompok"],
    groups: ["Database Kelompok", "Slot dan Kapasitas"]
  };

  const state = {
    page: "dashboard",
    students: [],
    groups: [],
    schedules: [],
    tempSchedules: [],
    attendance: [],
    receipts: [],
    studentQuery: "",
    studentPage: 1,
    activeGroupDay: "Senin",
    selectedStudentId: "",
    receiptDraft: {},
    reportMonth: new Date().toISOString().slice(0, 7),
    transitionTimer: null
  };

  const money = (value) =>
    new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(Number(value || 0));
  const dateIso = (date = new Date()) => date.toISOString().slice(0, 10);
  const monthIso = (date = new Date()) => date.toISOString().slice(0, 7);
  const timeHHMM = (value) => String(value || "").slice(0, 5);
  const cleanPhone = (phone) => String(phone || "").replace(/\D/g, "").replace(/^0/, "62");
  const escapeHtml = (value) =>
    String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[char]));

  function dayNameFromDate(value) {
    const index = new Date(value + "T00:00:00").getDay();
    return ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"][index];
  }

  function prettyDate(value) {
    return new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(
      new Date(value + "T00:00:00")
    );
  }

  function showToast(message, type = "success") {
    toast.textContent = message;
    toast.className = `toast show ${type}`;
    window.setTimeout(() => {
      toast.className = "toast";
    }, 2800);
  }

  function refreshIcons() {
    if (window.lucide) window.lucide.createIcons();
  }

  function openModal(title, bodyHtml) {
    modalRoot.innerHTML = `
      <div class="modal-backdrop" data-close-modal></div>
      <section class="modal-card">
        <header class="modal-head">
          <h3>${escapeHtml(title)}</h3>
          <button class="icon-btn" type="button" data-close-modal aria-label="Tutup"><i data-lucide="x"></i></button>
        </header>
        ${bodyHtml}
      </section>
    `;
    modalRoot.classList.remove("is-hidden");
    refreshIcons();
  }

  function closeModal() {
    modalRoot.classList.add("is-hidden");
    modalRoot.innerHTML = "";
  }

  async function loadAll() {
    const [students, groups, schedules, tempSchedules, attendance, receipts] = await Promise.all([
      store.students.list(),
      store.groups.list(),
      store.schedules.list(),
      store.tempSchedules.list(),
      store.attendance.list(),
      store.receipts.list()
    ]);
    Object.assign(state, { students, groups, schedules, tempSchedules, attendance, receipts });
    if (!state.selectedStudentId && students[0]) state.selectedStudentId = students[0].id;
  }

  function studentById(id) {
    return state.students.find((student) => student.id === id);
  }

  function groupById(id) {
    return state.groups.find((group) => group.id === id);
  }

  function filledCount(groupId) {
    return state.schedules.filter((item) => item.kelompok_id === groupId).length;
  }

  function remainingSlot(group) {
    if (group.slot_tersisa !== undefined && group.slot_tersisa !== null) return Number(group.slot_tersisa);
    return Math.max(0, Number(group.kapasitas || 0) - filledCount(group.id));
  }

  function generateReceiptNumber() {
    const month = (state.receiptDraft.tanggal_bayar || dateIso()).slice(5, 7);
    const year = (state.receiptDraft.tanggal_bayar || dateIso()).slice(0, 4);
    const count = state.receipts.filter((item) => item.nomor_kwitansi && item.nomor_kwitansi.includes(`KW-${month}-${year}`)).length + 1;
    return `KW-${month}-${year}-${String(count).padStart(3, "0")}`;
  }

  function hasScheduleConflict(studentId, targetGroupId, ignoreScheduleId = "") {
    const target = groupById(targetGroupId);
    if (!target) return false;
    return state.schedules.some((item) => {
      if (item.id === ignoreScheduleId || item.siswa_id !== studentId) return false;
      const group = groupById(item.kelompok_id);
      return group && group.hari === target.hari && timeHHMM(group.jam_mulai) === timeHHMM(target.jam_mulai) && timeHHMM(group.jam_selesai) === timeHHMM(target.jam_selesai);
    });
  }

  function setPage(page) {
    const shouldAnimate = appShell && !appShell.classList.contains("is-hidden") && pageRoot.innerHTML.trim();
    state.page = page;
    const [kicker, title] = pageMeta[page];
    pageKicker.textContent = kicker;
    pageTitle.textContent = title;
    document.querySelectorAll(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.page === page));
    sidebar.classList.remove("open");
    sidebarBackdrop.classList.remove("show");
    if (!shouldAnimate) {
      render();
      return;
    }
    window.clearTimeout(state.transitionTimer);
    pageRoot.classList.remove("page-transition-in");
    pageRoot.classList.add("page-transition-out");
    state.transitionTimer = window.setTimeout(() => {
      render();
      pageRoot.classList.remove("page-transition-out");
      pageRoot.classList.add("page-transition-in");
      window.setTimeout(() => pageRoot.classList.remove("page-transition-in"), 260);
    }, 150);
  }

  async function refreshAndRender() {
    await loadAll();
    render();
  }

  function render() {
    const renderers = {
      dashboard: renderDashboard,
      students: renderStudents,
      reports: renderReports,
      schedule: renderSchedule,
      receipt: renderReceipt,
      "new-student": renderNewStudent,
      "new-group": renderNewGroup,
      groups: renderGroups
    };
    renderers[state.page]();
    refreshIcons();
  }

  function renderStat(label, value, icon, tone) {
    return `
      <article class="stat-card ${tone}">
        <div>
          <span>${label}</span>
          <strong>${value}</strong>
        </div>
        <i data-lucide="${icon}"></i>
      </article>
    `;
  }

  function renderDashboard() {
    const today = dateIso();
    const todayName = dayNameFromDate(today);
    const todayGroups = state.groups.filter((group) => group.hari === todayName);
    const todayAttendance = state.attendance.filter((item) => item.tanggal === today);
    const currentMonth = monthIso();
    const monthReceipts = state.receipts.filter((item) => (item.tanggal_bayar || item.created_at || "").startsWith(currentMonth));

    pageRoot.innerHTML = `
      <section class="stat-grid">
        ${renderStat("Total Siswa", state.students.length, "users", "red")}
        ${renderStat("Jadwal Hari Ini", todayGroups.length, "calendar-check", "gold")}
        ${renderStat("Kehadiran Hari Ini", todayAttendance.length, "clipboard-check", "green")}
        ${renderStat("Kwitansi Bulan Ini", monthReceipts.length, "receipt-text", "blue")}
      </section>

      <section class="panel">
        <div class="panel-head">
          <div>
            <p class="eyebrow">Jadwal Hari Ini</p>
            <h3>${prettyDate(today)}</h3>
          </div>
          <span class="badge">${todayName}</span>
        </div>
        <div class="today-list">
          ${todayGroups.length ? todayGroups.map(renderTodayGroup).join("") : `<div class="empty-state">Tidak ada jadwal hari ini</div>`}
        </div>
      </section>

      <section class="quick-grid">
        <button class="quick-action" data-go="new-student"><i data-lucide="user-plus"></i><span>Siswa Baru</span></button>
        <button class="quick-action" data-go="new-group"><i data-lucide="folder-plus"></i><span>Input Kelompok</span></button>
        <button class="quick-action" data-go="receipt"><i data-lucide="receipt-text"></i><span>Buat Kwitansi</span></button>
        <button class="quick-action" data-go="reports"><i data-lucide="bar-chart-3"></i><span>Laporan Terbaru</span></button>
      </section>
    `;

    pageRoot.querySelectorAll("[data-go]").forEach((button) => button.addEventListener("click", () => setPage(button.dataset.go)));
    pageRoot.querySelectorAll("[data-attendance]").forEach((input) => {
      input.addEventListener("change", async () => {
        await store.attendance.toggle({
          siswa_id: input.dataset.student,
          kelompok_id: input.dataset.group,
          tanggal: today
        });
        await refreshAndRender();
      });
    });
  }

  function renderTodayGroup(group) {
    const today = dateIso();
    const regular = state.schedules
      .filter((item) => item.kelompok_id === group.id)
      .map((item) => ({ ...item, student: studentById(item.siswa_id), isTemp: false }));
    const temporary = state.tempSchedules
      .filter((item) => item.kelompok_tujuan_id === group.id && item.tanggal_pindah === today)
      .map((item) => ({ ...item, kelompok_id: group.id, student: studentById(item.siswa_id), isTemp: true }));
    const rows = [...regular, ...temporary].filter((item) => item.student);

    return `
      <article class="schedule-card">
        <header>
          <div>
            <h4>${escapeHtml(group.nama_kelompok)}</h4>
            <span>${timeHHMM(group.jam_mulai)} - ${timeHHMM(group.jam_selesai)}</span>
          </div>
          <span class="badge ${remainingSlot(group) === 0 ? "danger" : ""}">${remainingSlot(group)} slot</span>
        </header>
        <div class="attendance-list">
          ${
            rows.length
              ? rows
                  .map((row) => {
                    const checked = state.attendance.some(
                      (item) => item.siswa_id === row.student.id && item.kelompok_id === group.id && item.tanggal === today
                    );
                    return `
                      <label class="attendance-row">
                        <input type="checkbox" data-attendance data-student="${row.student.id}" data-group="${group.id}" ${checked ? "checked" : ""}>
                        <span>${escapeHtml(row.student.nama)}</span>
                        ${row.isTemp ? `<em class="badge soft">Pindahan</em>` : ""}
                      </label>
                    `;
                  })
                  .join("")
              : `<div class="mini-empty">Belum ada siswa di kelompok ini</div>`
          }
        </div>
      </article>
    `;
  }

  function studentForm(values = {}) {
    return `
      <form id="student-form" class="form-grid">
        <input type="hidden" name="id" value="${escapeHtml(values.id || "")}">
        <label>Nama Siswa<input name="nama" required value="${escapeHtml(values.nama || "")}" placeholder="Nama lengkap"></label>
        <label>Kelas<input name="kelas" required value="${escapeHtml(values.kelas || "")}" placeholder="Contoh: 7A"></label>
        <label>Asal Sekolah<input name="asal_sekolah" required value="${escapeHtml(values.asal_sekolah || "")}" placeholder="Nama sekolah"></label>
        <label>No. Telepon<input name="no_telp" required value="${escapeHtml(values.no_telp || "")}" placeholder="628xxxx"></label>
        <div class="form-actions">
          <button class="btn btn-primary" type="submit"><i data-lucide="save"></i>Simpan</button>
        </div>
      </form>
    `;
  }

  function bindStudentForm(form, afterSave) {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(form));
      const payload = {
        nama: data.nama.trim(),
        kelas: data.kelas.trim(),
        asal_sekolah: data.asal_sekolah.trim(),
        no_telp: data.no_telp.trim()
      };
      if (data.id) {
        await store.students.update(data.id, payload);
        showToast(`Data ${payload.nama} berhasil diperbarui`);
      } else {
        await store.students.create(payload);
        showToast(`Siswa ${payload.nama} berhasil ditambahkan`);
      }
      await loadAll();
      afterSave();
    });
  }

  function renderNewStudent() {
    pageRoot.innerHTML = `
      <section class="panel narrow">
        <div class="panel-head">
          <div>
            <p class="eyebrow">Form Input</p>
            <h3>Siswa Baru</h3>
          </div>
        </div>
        ${studentForm()}
      </section>
    `;
    bindStudentForm(pageRoot.querySelector("#student-form"), () => {
      setPage("students");
    });
  }

  function renderStudents() {
    const filtered = state.students.filter((student) => student.nama.toLowerCase().includes(state.studentQuery.toLowerCase()));
    const perPage = 20;
    const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
    state.studentPage = Math.min(state.studentPage, totalPages);
    const start = (state.studentPage - 1) * perPage;
    const rows = filtered.slice(start, start + perPage);

    pageRoot.innerHTML = `
      <section class="panel">
        <div class="toolbar">
          <label class="search-box"><i data-lucide="search"></i><input id="student-search" placeholder="Cari nama siswa" value="${escapeHtml(state.studentQuery)}"></label>
          <button class="btn btn-primary" data-add-student type="button"><i data-lucide="user-plus"></i>Tambah Siswa</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr><th>No</th><th>Nama</th><th>Kelas</th><th>Asal Sekolah</th><th>No. Telepon</th><th>Tanggal Input</th><th>Aksi</th></tr>
            </thead>
            <tbody>
              ${
                rows.length
                  ? rows
                      .map(
                        (student, index) => `
                          <tr>
                            <td>${start + index + 1}</td>
                            <td><strong>${escapeHtml(student.nama)}</strong></td>
                            <td>${escapeHtml(student.kelas)}</td>
                            <td>${escapeHtml(student.asal_sekolah)}</td>
                            <td>${escapeHtml(student.no_telp)}</td>
                            <td>${new Date(student.created_at).toLocaleDateString("id-ID")}</td>
                            <td class="row-actions">
                              <button class="icon-btn" data-edit-student="${student.id}" title="Edit"><i data-lucide="pencil"></i></button>
                              <button class="icon-btn danger" data-delete-student="${student.id}" title="Hapus"><i data-lucide="trash-2"></i></button>
                            </td>
                          </tr>
                        `
                      )
                      .join("")
                  : `<tr><td colspan="7" class="empty-row">Belum ada data siswa</td></tr>`
              }
            </tbody>
          </table>
        </div>
        <div class="pagination">
          <button class="btn btn-soft" data-prev-page ${state.studentPage === 1 ? "disabled" : ""}>Sebelumnya</button>
          <span>Halaman ${state.studentPage} dari ${totalPages}</span>
          <button class="btn btn-soft" data-next-page ${state.studentPage === totalPages ? "disabled" : ""}>Berikutnya</button>
        </div>
      </section>
    `;

    pageRoot.querySelector("#student-search").addEventListener("input", (event) => {
      state.studentQuery = event.target.value;
      state.studentPage = 1;
      renderStudents();
    });
    pageRoot.querySelector("[data-add-student]").addEventListener("click", () => setPage("new-student"));
    pageRoot.querySelector("[data-prev-page]").addEventListener("click", () => {
      state.studentPage -= 1;
      renderStudents();
    });
    pageRoot.querySelector("[data-next-page]").addEventListener("click", () => {
      state.studentPage += 1;
      renderStudents();
    });
    pageRoot.querySelectorAll("[data-edit-student]").forEach((button) => {
      button.addEventListener("click", () => {
        const student = studentById(button.dataset.editStudent);
        openModal("Edit Siswa", studentForm(student));
        bindStudentForm(modalRoot.querySelector("#student-form"), async () => {
          closeModal();
          await refreshAndRender();
        });
      });
    });
    pageRoot.querySelectorAll("[data-delete-student]").forEach((button) => {
      button.addEventListener("click", async () => {
        const student = studentById(button.dataset.deleteStudent);
        if (!confirm(`Apakah kamu yakin menghapus ${student.nama}? Semua jadwal terkait juga akan terhapus.`)) return;
        await store.students.remove(student.id);
        showToast("Siswa berhasil dihapus");
        await refreshAndRender();
      });
    });
  }

  function groupForm(values = {}) {
    return `
      <form id="group-form" class="form-grid">
        <input type="hidden" name="id" value="${escapeHtml(values.id || "")}">
        <label>Hari
          <select name="hari" required>
            ${days.map((day) => `<option ${values.hari === day ? "selected" : ""}>${day}</option>`).join("")}
          </select>
        </label>
        <label>Jam Mulai (WIB)<input name="jam_mulai" type="text" inputmode="numeric" required pattern="^([01][0-9]|2[0-3]):[0-5][0-9]$" maxlength="5" value="${escapeHtml(timeHHMM(values.jam_mulai))}" placeholder="13:00" title="Gunakan format 24 jam, contoh 13:00"></label>
        <label>Jam Selesai (WIB)<input name="jam_selesai" type="text" inputmode="numeric" required pattern="^([01][0-9]|2[0-3]):[0-5][0-9]$" maxlength="5" value="${escapeHtml(timeHHMM(values.jam_selesai))}" placeholder="14:00" title="Gunakan format 24 jam, contoh 14:00"></label>
        <label>Nama Kelompok<input name="nama_kelompok" required value="${escapeHtml(values.nama_kelompok || "")}" placeholder="Kelompok A"></label>
        <label>Kapasitas<input name="kapasitas" type="number" min="1" required value="${escapeHtml(values.kapasitas || 4)}"></label>
        <div class="form-actions">
          <button class="btn btn-primary" type="submit"><i data-lucide="save"></i>Simpan</button>
        </div>
      </form>
    `;
  }

  function bindGroupForm(form, afterSave) {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(form));
      const timePattern = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
      if (!timePattern.test(data.jam_mulai) || !timePattern.test(data.jam_selesai)) {
        showToast("Jam harus memakai format 24 jam WIB, contoh 13:00", "error");
        return;
      }
      if (data.jam_selesai <= data.jam_mulai) {
        showToast("Jam selesai harus lebih besar dari jam mulai", "error");
        return;
      }
      const duplicate = state.groups.find(
        (group) =>
          group.id !== data.id &&
          group.hari === data.hari &&
          group.nama_kelompok.toLowerCase() === data.nama_kelompok.trim().toLowerCase()
      );
      if (duplicate) {
        showToast("Nama kelompok dan hari tidak boleh duplikat", "error");
        return;
      }
      const payload = {
        hari: data.hari,
        jam_mulai: data.jam_mulai,
        jam_selesai: data.jam_selesai,
        nama_kelompok: data.nama_kelompok.trim(),
        kapasitas: Number(data.kapasitas)
      };
      if (data.id) {
        await store.groups.update(data.id, payload);
        showToast("Kelompok berhasil diperbarui");
      } else {
        await store.groups.create(payload);
        showToast("Kelompok berhasil ditambahkan");
      }
      await loadAll();
      afterSave();
    });
  }

  function renderNewGroup() {
    pageRoot.innerHTML = `
      <section class="panel narrow">
        <div class="panel-head">
          <div>
            <p class="eyebrow">Form Input</p>
            <h3>Kelompok Baru</h3>
          </div>
        </div>
        ${groupForm()}
      </section>
    `;
    bindGroupForm(pageRoot.querySelector("#group-form"), () => setPage("groups"));
  }

  function renderGroups() {
    pageRoot.innerHTML = `
      <section class="panel">
        <div class="tabs">
          ${days.map((day) => `<button class="tab ${state.activeGroupDay === day ? "active" : ""}" data-day="${day}">${day}</button>`).join("")}
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Nama Kelompok</th><th>Jam</th><th>Kapasitas</th><th>Terisi</th><th>Sisa Slot</th><th>Aksi</th></tr></thead>
            <tbody>
              ${renderGroupRows()}
            </tbody>
          </table>
        </div>
      </section>
    `;
    pageRoot.querySelectorAll("[data-day]").forEach((button) => {
      button.addEventListener("click", () => {
        state.activeGroupDay = button.dataset.day;
        renderGroups();
      });
    });
    pageRoot.querySelectorAll("[data-edit-group]").forEach((button) => {
      button.addEventListener("click", () => {
        const group = groupById(button.dataset.editGroup);
        openModal("Edit Kelompok", groupForm(group));
        bindGroupForm(modalRoot.querySelector("#group-form"), async () => {
          closeModal();
          await refreshAndRender();
        });
      });
    });
    pageRoot.querySelectorAll("[data-delete-group]").forEach((button) => {
      button.addEventListener("click", async () => {
        const group = groupById(button.dataset.deleteGroup);
        const warning = filledCount(group.id) ? " Kelompok ini masih memiliki siswa terjadwal." : "";
        if (!confirm(`Hapus ${group.nama_kelompok}?${warning}`)) return;
        await store.groups.remove(group.id);
        showToast("Kelompok berhasil dihapus");
        await refreshAndRender();
      });
    });
  }

  function renderGroupRows() {
    const groups = state.groups.filter((group) => group.hari === state.activeGroupDay);
    if (!groups.length) return `<tr><td colspan="6" class="empty-row">Belum ada kelompok di hari ${state.activeGroupDay}</td></tr>`;
    return groups
      .map(
        (group) => `
          <tr>
            <td><strong>${escapeHtml(group.nama_kelompok)}</strong></td>
            <td>${timeHHMM(group.jam_mulai)} - ${timeHHMM(group.jam_selesai)}</td>
            <td>${group.kapasitas}</td>
            <td>${filledCount(group.id)}</td>
            <td><span class="badge ${remainingSlot(group) === 0 ? "danger" : ""}">${remainingSlot(group)}</span></td>
            <td class="row-actions">
              <button class="icon-btn" data-edit-group="${group.id}" title="Edit"><i data-lucide="pencil"></i></button>
              <button class="icon-btn danger" data-delete-group="${group.id}" title="Hapus"><i data-lucide="trash-2"></i></button>
            </td>
          </tr>
        `
      )
      .join("");
  }

  function renderSchedule() {
    const selected = studentById(state.selectedStudentId);
    const selectedSchedules = state.schedules.filter((item) => item.siswa_id === state.selectedStudentId);
    pageRoot.innerHTML = `
      <section class="split-grid">
        <div class="panel">
          <div class="panel-head">
            <div>
              <p class="eyebrow">Pilih Siswa</p>
              <h3>Assign Jadwal</h3>
            </div>
          </div>
          <label class="full-label">Nama Siswa
            <select id="schedule-student">
              ${state.students.map((student) => `<option value="${student.id}" ${student.id === state.selectedStudentId ? "selected" : ""}>${escapeHtml(student.nama)}</option>`).join("")}
            </select>
          </label>
          <form id="schedule-form" class="form-grid compact">
            <label>Hari
              <select name="hari" id="schedule-day">
                ${days.map((day) => `<option>${day}</option>`).join("")}
              </select>
            </label>
            <label>Kelompok
              <select name="kelompok_id" id="schedule-group"></select>
            </label>
            <div class="form-actions">
              <button class="btn btn-primary" type="submit"><i data-lucide="calendar-plus"></i>Tambah Hari</button>
            </div>
          </form>
        </div>
        <div class="panel">
          <div class="panel-head">
            <div>
              <p class="eyebrow">Jadwal Siswa</p>
              <h3>${selected ? escapeHtml(selected.nama) : "Belum ada siswa"}</h3>
            </div>
          </div>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Hari</th><th>Kelompok</th><th>Jam</th><th>Aksi</th></tr></thead>
              <tbody>
                ${
                  selectedSchedules.length
                    ? selectedSchedules
                        .map((item) => {
                          const group = groupById(item.kelompok_id);
                          if (!group) return "";
                          return `
                            <tr>
                              <td>${group.hari}</td>
                              <td><strong>${escapeHtml(group.nama_kelompok)}</strong></td>
                              <td>${timeHHMM(group.jam_mulai)} - ${timeHHMM(group.jam_selesai)}</td>
                              <td class="row-actions">
                                <button class="icon-btn" data-edit-schedule="${item.id}" title="Ganti kelompok"><i data-lucide="pencil"></i></button>
                                <button class="icon-btn" data-temp-move="${item.id}" title="Pindah sementara"><i data-lucide="repeat-2"></i></button>
                                <button class="icon-btn danger" data-delete-schedule="${item.id}" title="Hapus"><i data-lucide="trash-2"></i></button>
                              </td>
                            </tr>
                          `;
                        })
                        .join("")
                    : `<tr><td colspan="4" class="empty-row">Siswa ini belum punya jadwal</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>
      </section>
    `;

    const studentSelect = pageRoot.querySelector("#schedule-student");
    const daySelect = pageRoot.querySelector("#schedule-day");
    const groupSelect = pageRoot.querySelector("#schedule-group");
    const updateGroupOptions = () => {
      const groups = state.groups.filter((group) => group.hari === daySelect.value);
      groupSelect.innerHTML =
        groups
          .map((group) => {
            const full = remainingSlot(group) <= 0;
            return `<option value="${group.id}" ${full ? "disabled" : ""}>${escapeHtml(group.nama_kelompok)} - ${timeHHMM(group.jam_mulai)} (${full ? "Penuh" : `${remainingSlot(group)} slot`})</option>`;
          })
          .join("") || `<option disabled>Tidak ada kelompok</option>`;
    };
    updateGroupOptions();
    daySelect.addEventListener("change", updateGroupOptions);
    studentSelect.addEventListener("change", () => {
      state.selectedStudentId = studentSelect.value;
      renderSchedule();
    });
    pageRoot.querySelector("#schedule-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!state.selectedStudentId || !groupSelect.value) return;
      const duplicate = state.schedules.some((item) => item.siswa_id === state.selectedStudentId && item.kelompok_id === groupSelect.value);
      if (duplicate) {
        showToast("Siswa sudah ada di kelompok ini", "error");
        return;
      }
      if (hasScheduleConflict(state.selectedStudentId, groupSelect.value)) {
        showToast("Siswa sudah punya jadwal di hari dan jam yang sama", "error");
        return;
      }
      await store.schedules.create({ siswa_id: state.selectedStudentId, kelompok_id: groupSelect.value });
      showToast("Jadwal berhasil ditambahkan");
      await refreshAndRender();
    });
    pageRoot.querySelectorAll("[data-delete-schedule]").forEach((button) => {
      button.addEventListener("click", async () => {
        if (!confirm("Hapus jadwal ini?")) return;
        await store.schedules.remove(button.dataset.deleteSchedule);
        showToast("Jadwal berhasil dihapus");
        await refreshAndRender();
      });
    });
    pageRoot.querySelectorAll("[data-edit-schedule]").forEach((button) =>
      button.addEventListener("click", () => openEditScheduleModal(button.dataset.editSchedule))
    );
    pageRoot.querySelectorAll("[data-temp-move]").forEach((button) => button.addEventListener("click", () => openTempMoveModal(button.dataset.tempMove)));
  }

  function openEditScheduleModal(scheduleId) {
    const schedule = state.schedules.find((item) => item.id === scheduleId);
    const currentGroup = groupById(schedule.kelompok_id);
    openModal(
      "Ganti Kelompok",
      `
        <form id="edit-schedule-form" class="form-grid">
          <label>Hari
            <select name="hari" id="edit-schedule-day">
              ${days.map((day) => `<option ${currentGroup.hari === day ? "selected" : ""}>${day}</option>`).join("")}
            </select>
          </label>
          <label>Kelompok
            <select name="kelompok_id" id="edit-schedule-group"></select>
          </label>
          <div class="form-actions">
            <button class="btn btn-primary" type="submit"><i data-lucide="save"></i>Simpan</button>
          </div>
        </form>
      `
    );

    const daySelect = modalRoot.querySelector("#edit-schedule-day");
    const groupSelect = modalRoot.querySelector("#edit-schedule-group");
    const updateOptions = () => {
      const groups = state.groups.filter((group) => group.hari === daySelect.value);
      groupSelect.innerHTML = groups
        .map((group) => {
          const isCurrent = group.id === currentGroup.id;
          const full = remainingSlot(group) <= 0 && !isCurrent;
          return `<option value="${group.id}" ${isCurrent ? "selected" : ""} ${full ? "disabled" : ""}>${escapeHtml(group.nama_kelompok)} - ${timeHHMM(group.jam_mulai)} (${full ? "Penuh" : `${remainingSlot(group)} slot`})</option>`;
        })
        .join("");
    };
    updateOptions();
    daySelect.addEventListener("change", updateOptions);
    modalRoot.querySelector("#edit-schedule-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(event.target));
      if (data.kelompok_id === schedule.kelompok_id) {
        closeModal();
        return;
      }
      const duplicate = state.schedules.some((item) => item.id !== schedule.id && item.siswa_id === schedule.siswa_id && item.kelompok_id === data.kelompok_id);
      if (duplicate) {
        showToast("Siswa sudah ada di kelompok ini", "error");
        return;
      }
      if (hasScheduleConflict(schedule.siswa_id, data.kelompok_id, schedule.id)) {
        showToast("Siswa sudah punya jadwal di hari dan jam yang sama", "error");
        return;
      }
      await store.schedules.update(schedule.id, { kelompok_id: data.kelompok_id });
      closeModal();
      showToast("Jadwal berhasil diperbarui");
      await refreshAndRender();
    });
  }

  function openTempMoveModal(scheduleId) {
    const schedule = state.schedules.find((item) => item.id === scheduleId);
    const origin = groupById(schedule.kelompok_id);
    const options = state.groups
      .filter((group) => group.id !== origin.id && remainingSlot(group) > 0)
      .map((group) => `<option value="${group.id}">${group.hari} - ${escapeHtml(group.nama_kelompok)} (${timeHHMM(group.jam_mulai)}, ${remainingSlot(group)} slot)</option>`)
      .join("");
    openModal(
      "Pindah Sementara",
      `
        <form id="temp-form" class="form-grid">
          <p class="form-note">Asal: ${origin.hari}, ${escapeHtml(origin.nama_kelompok)} ${timeHHMM(origin.jam_mulai)} - ${timeHHMM(origin.jam_selesai)}</p>
          <label>Tanggal Pindah<input type="date" name="tanggal_pindah" min="${dateIso()}" required></label>
          <label>Kelompok Tujuan<select name="kelompok_tujuan_id" required>${options || `<option disabled>Tidak ada slot tersedia</option>`}</select></label>
          <div class="form-actions">
            <button class="btn btn-primary" type="submit"><i data-lucide="save"></i>Simpan</button>
          </div>
        </form>
      `
    );
    modalRoot.querySelector("#temp-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(event.target));
      const target = groupById(data.kelompok_tujuan_id);
      if (dayNameFromDate(data.tanggal_pindah) !== target.hari) {
        showToast(`Tanggal harus jatuh pada hari ${target.hari}`, "error");
        return;
      }
      await store.tempSchedules.create({
        siswa_id: schedule.siswa_id,
        kelompok_asal_id: schedule.kelompok_id,
        kelompok_tujuan_id: data.kelompok_tujuan_id,
        tanggal_pindah: data.tanggal_pindah
      });
      closeModal();
      showToast("Jadwal sementara berhasil dibuat");
      await refreshAndRender();
    });
  }

  function renderReceipt() {
    const draft = {
      siswa_id: state.selectedStudentId || (state.students[0] && state.students[0].id) || "",
      tanggal_bayar: dateIso(),
      jenis_pembayaran: "Bulanan",
      metode_pembayaran: "Transfer Bank",
      nominal: 0,
      jumlah_pertemuan: 4,
      keterangan: cfg.DEFAULT_RECEIPT_NOTE,
      nama_bank: "BCA",
      no_rekening: "",
      ...state.receiptDraft
    };
    state.receiptDraft = draft;

    pageRoot.innerHTML = `
      <section class="receipt-grid">
        <div class="panel">
          <div class="panel-head"><div><p class="eyebrow">Form Input</p><h3>Data Pembayaran</h3></div></div>
          <form id="receipt-form" class="form-grid compact">
            <label>Nama Siswa<select name="siswa_id">${state.students.map((student) => `<option value="${student.id}" ${student.id === draft.siswa_id ? "selected" : ""}>${escapeHtml(student.nama)}</option>`).join("")}</select></label>
            <label>Tanggal Pembayaran<input name="tanggal_bayar" type="date" value="${draft.tanggal_bayar}" required></label>
            <label>Jenis Pembayaran<select name="jenis_pembayaran"><option>Bulanan</option><option>Daftar Baru</option><option>Lainnya</option></select></label>
            <label>Metode Pembayaran<select name="metode_pembayaran"><option>Transfer Bank</option><option>Tunai</option><option>QRIS</option></select></label>
            <label>Nominal Pembayaran<input name="nominal" type="number" min="0" value="${draft.nominal}" required></label>
            <label>Jumlah Pertemuan<select name="jumlah_pertemuan">${Array.from({ length: 8 }, (_, index) => `<option value="${index + 1}" ${Number(draft.jumlah_pertemuan) === index + 1 ? "selected" : ""}>${index + 1} kali</option>`).join("")}</select></label>
            <label>Keterangan<input name="keterangan" readonly value="${escapeHtml(draft.keterangan)}"></label>
            <label>Nama Bank<input name="nama_bank" value="${escapeHtml(draft.nama_bank)}" placeholder="BCA"></label>
            <label>No. Rekening<input name="no_rekening" value="${escapeHtml(draft.no_rekening)}" placeholder="123456789"></label>
            <div class="form-actions wide">
              <button class="btn btn-primary" type="submit"><i data-lucide="save"></i>Simpan Kwitansi</button>
              <button class="btn btn-soft" type="button" id="download-receipt"><i data-lucide="download"></i>Download PNG</button>
              <button class="btn btn-soft" type="button" id="share-receipt"><i data-lucide="message-circle"></i>Kirim WhatsApp</button>
            </div>
          </form>
        </div>
        <div class="panel preview-panel">
          ${receiptPreview(draft)}
        </div>
      </section>
    `;

    const form = pageRoot.querySelector("#receipt-form");
    form.addEventListener("input", () => {
      state.receiptDraft = { ...state.receiptDraft, ...Object.fromEntries(new FormData(form)) };
      pageRoot.querySelector(".preview-panel").innerHTML = receiptPreview(state.receiptDraft);
    });
    form.addEventListener("change", () => {
      state.receiptDraft = { ...state.receiptDraft, ...Object.fromEntries(new FormData(form)) };
      pageRoot.querySelector(".preview-panel").innerHTML = receiptPreview(state.receiptDraft);
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const payload = { ...state.receiptDraft, ...Object.fromEntries(new FormData(form)) };
      await store.receipts.create({
        ...payload,
        nomor_kwitansi: generateReceiptNumber(),
        nominal: Number(payload.nominal),
        jumlah_pertemuan: Number(payload.jumlah_pertemuan)
      });
      showToast("Kwitansi berhasil disimpan");
      await refreshAndRender();
    });
    pageRoot.querySelector("#download-receipt").addEventListener("click", downloadReceipt);
    pageRoot.querySelector("#share-receipt").addEventListener("click", shareReceipt);
  }

  function receiptPreview(draft) {
    const student = studentById(draft.siswa_id) || {};
    return `
      <article id="receipt-preview" class="receipt-preview">
        <header>
          <div class="receipt-logo">Wu</div>
          <div>
            <h3>Wu Laoshi</h3>
            <p>Les Private Bahasa Mandarin</p>
          </div>
          <strong>${generateReceiptNumber()}</strong>
        </header>
        <div class="receipt-meta">
          <span>Tanggal</span><strong>${draft.tanggal_bayar ? new Date(draft.tanggal_bayar + "T00:00:00").toLocaleDateString("id-ID") : "-"}</strong>
          <span>Nama Siswa</span><strong>${escapeHtml(student.nama || "-")}</strong>
        </div>
        <table>
          <thead><tr><th>Keterangan</th><th>Pertemuan</th><th>Nominal</th></tr></thead>
          <tbody><tr><td>${escapeHtml(draft.keterangan || cfg.DEFAULT_RECEIPT_NOTE)}</td><td>${draft.jumlah_pertemuan || 0} kali</td><td>${money(draft.nominal)}</td></tr></tbody>
        </table>
        <div class="receipt-total"><span>Total</span><strong>${money(draft.nominal)}</strong></div>
        <div class="receipt-info">
          <p>Metode: <strong>${escapeHtml(draft.metode_pembayaran || "-")}</strong></p>
          <p>Rekening: <strong>${escapeHtml(draft.nama_bank || "-")} - ${escapeHtml(draft.no_rekening || "-")}</strong></p>
        </div>
        <footer>
          <div class="signature-line">Tanda tangan / cap</div>
          <p>Terima kasih atas kepercayaannya kepada Wu Laoshi.</p>
        </footer>
      </article>
    `;
  }

  async function downloadReceipt() {
    if (!window.html2canvas) {
      showToast("Library html2canvas belum termuat", "error");
      return;
    }
    const canvas = await window.html2canvas(document.querySelector("#receipt-preview"), { scale: 2, backgroundColor: "#ffffff" });
    const link = document.createElement("a");
    link.download = `${generateReceiptNumber()}.png`;
    link.href = canvas.toDataURL("image/png");
    link.click();
  }

  function shareReceipt() {
    const draft = state.receiptDraft;
    const student = studentById(draft.siswa_id) || {};
    const period = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric" }).format(new Date((draft.tanggal_bayar || dateIso()) + "T00:00:00"));
    const message = `Halo\n\nBerikut informasi pembayaran les Bahasa Mandarin:\n\nNama Siswa: ${student.nama || "-"}\nPeriode: ${period}\nJumlah Pertemuan: ${draft.jumlah_pertemuan || 0} kali\nTotal Pembayaran: ${money(draft.nominal)}\nRekening: ${draft.nama_bank || "-"} - ${draft.no_rekening || "-"}\nMetode: ${draft.metode_pembayaran || "-"}\n\nTerima kasih atas kepercayaannya kepada Wu Laoshi.\n\nWu Laoshi - Les Bahasa Mandarin`;
    window.open(`https://wa.me/${cleanPhone(student.no_telp)}?text=${encodeURIComponent(message)}`, "_blank");
  }

  function renderReports() {
    const month = state.reportMonth;
    pageRoot.innerHTML = `
      <section class="panel">
        <div class="toolbar">
          <label class="month-filter">Bulan laporan<input id="report-month" type="month" value="${month}"></label>
          <button class="btn btn-soft" type="button" disabled><i data-lucide="file-down"></i>Export v1.1</button>
        </div>
        <div class="table-wrap">
          <table>
            <thead><tr><th>No</th><th>Nama Siswa</th><th>Kelas</th><th>Kelompok</th><th>Total Kehadiran</th><th>Kwitansi Bulan Ini</th><th>Nominal Terakhir</th></tr></thead>
            <tbody>
              ${
                state.students.length
                  ? state.students.map((student, index) => renderReportRow(student, index, month)).join("")
                  : `<tr><td colspan="7" class="empty-row">Belum ada data laporan</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </section>
    `;
    pageRoot.querySelector("#report-month").addEventListener("change", (event) => {
      state.reportMonth = event.target.value;
      renderReports();
    });
  }

  function renderReportRow(student, index, month) {
    const schedules = state.schedules.filter((item) => item.siswa_id === student.id);
    const groups = schedules.map((item) => groupById(item.kelompok_id)).filter(Boolean);
    const attendanceCount = state.attendance.filter((item) => item.siswa_id === student.id && item.tanggal.startsWith(month)).length;
    const receipts = state.receipts.filter((item) => item.siswa_id === student.id && (item.tanggal_bayar || item.created_at || "").startsWith(month));
    const latest = receipts[receipts.length - 1];
    return `
      <tr class="${receipts.length ? "" : "warning-row"}">
        <td>${index + 1}</td>
        <td><strong>${escapeHtml(student.nama)}</strong></td>
        <td>${escapeHtml(student.kelas)}</td>
        <td>${groups.map((group) => `${group.nama_kelompok} (${group.hari})`).join(", ") || "-"}</td>
        <td>${attendanceCount}</td>
        <td>${receipts.length ? `<span class="badge green">Ada</span>` : `<span class="badge warn">Belum Ada</span>`}</td>
        <td>${latest ? money(latest.nominal) : "-"}</td>
      </tr>
    `;
  }

  async function boot() {
    connectionPill.textContent = store.mode === "supabase" ? "Supabase aktif" : "Demo lokal";
    document.querySelector("#login-helper").textContent =
      store.mode === "supabase" ? "Masuk menggunakan akun Supabase Auth." : "Supabase belum dikonfigurasi. Gunakan Mode Demo untuk mencoba aplikasi.";
    document.querySelector("#demo-login").style.display = cfg.ENABLE_DEMO_MODE ? "inline-flex" : "none";

    bindGlobalEvents();
    const session = await store.getSession();
    if (session) {
      loginScreen.classList.add("is-hidden");
      appShell.classList.remove("is-hidden");
      await refreshAndRender();
    }
    refreshIcons();
  }

  function bindGlobalEvents() {
    document.querySelector("#login-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const email = document.querySelector("#login-email").value;
      const password = document.querySelector("#login-password").value;
      try {
        await store.signIn({ email, password });
        loginScreen.classList.add("is-hidden");
        appShell.classList.remove("is-hidden");
        await refreshAndRender();
      } catch (error) {
        showToast("Email atau kata sandi salah", "error");
      }
    });
    document.querySelector("#demo-login").addEventListener("click", async () => {
      await store.signIn({});
      loginScreen.classList.add("is-hidden");
      appShell.classList.remove("is-hidden");
      await refreshAndRender();
    });
    document.querySelector("#logout-btn").addEventListener("click", async () => {
      await store.signOut();
      appShell.classList.add("is-hidden");
      loginScreen.classList.remove("is-hidden");
      showToast("Berhasil logout");
    });
    document.querySelectorAll(".nav-item").forEach((button) => button.addEventListener("click", () => setPage(button.dataset.page)));
    document.addEventListener("click", (event) => {
      const clickable = event.target.closest("button, .quick-action, .tab");
      if (!clickable || clickable.disabled) return;
      clickable.classList.remove("click-pop");
      void clickable.offsetWidth;
      clickable.classList.add("click-pop");
      window.setTimeout(() => clickable.classList.remove("click-pop"), 260);
    });
    document.querySelector("#menu-toggle").addEventListener("click", () => {
      sidebar.classList.add("open");
      sidebarBackdrop.classList.add("show");
    });
    sidebarBackdrop.addEventListener("click", () => {
      sidebar.classList.remove("open");
      sidebarBackdrop.classList.remove("show");
    });
    modalRoot.addEventListener("click", (event) => {
      if (event.target.closest("[data-close-modal]")) closeModal();
    });
  }

  boot().catch((error) => {
    console.error(error);
    showToast(error.message || "Aplikasi gagal dimuat", "error");
  });
})();
