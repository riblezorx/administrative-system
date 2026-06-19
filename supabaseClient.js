(function () {
  const cfg = window.APP_CONFIG || {};
  const hasSupabaseConfig =
    cfg.SUPABASE_URL &&
    cfg.SUPABASE_ANON_KEY &&
    !cfg.SUPABASE_URL.includes("YOUR_PROJECT_REF") &&
    !cfg.SUPABASE_ANON_KEY.includes("YOUR_SUPABASE");

  const days = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
  const storageKey = "wu-laoshi-admin-demo-v1";

  const uid = () =>
    crypto && crypto.randomUUID
      ? crypto.randomUUID()
      : "id-" + Date.now() + "-" + Math.random().toString(16).slice(2);

  const todayIso = () => new Date().toISOString().slice(0, 10);

  function defaultState() {
    const students = [
      {
        id: uid(),
        nama: "Alicia Tan",
        kelas: "7A",
        asal_sekolah: "SMP Pelita",
        no_telp: "6281234567890",
        created_at: new Date().toISOString()
      },
      {
        id: uid(),
        nama: "Brandon Wijaya",
        kelas: "SMA 1",
        asal_sekolah: "SMA Harapan",
        no_telp: "6282211122233",
        created_at: new Date().toISOString()
      },
      {
        id: uid(),
        nama: "Celine Huang",
        kelas: "6B",
        asal_sekolah: "SD Kasih",
        no_telp: "6285577788899",
        created_at: new Date().toISOString()
      }
    ];

    const groups = [
      {
        id: uid(),
        hari: days[new Date().getDay() === 0 ? 0 : Math.max(0, new Date().getDay() - 1)] || "Senin",
        jam_mulai: "13:00",
        jam_selesai: "14:00",
        nama_kelompok: "Kelompok A",
        kapasitas: 4,
        slot_tersisa: 2,
        created_at: new Date().toISOString()
      },
      {
        id: uid(),
        hari: "Rabu",
        jam_mulai: "16:00",
        jam_selesai: "17:00",
        nama_kelompok: "Kelompok B",
        kapasitas: 3,
        slot_tersisa: 2,
        created_at: new Date().toISOString()
      }
    ];

    return {
      auth: { demo: false },
      students,
      groups,
      schedules: [
        { id: uid(), siswa_id: students[0].id, kelompok_id: groups[0].id, created_at: new Date().toISOString() },
        { id: uid(), siswa_id: students[1].id, kelompok_id: groups[0].id, created_at: new Date().toISOString() },
        { id: uid(), siswa_id: students[2].id, kelompok_id: groups[1].id, created_at: new Date().toISOString() }
      ],
      tempSchedules: [],
      attendance: [],
      receipts: []
    };
  }

  function loadState() {
    const raw = localStorage.getItem(storageKey);
    if (!raw) {
      const seeded = defaultState();
      localStorage.setItem(storageKey, JSON.stringify(seeded));
      return seeded;
    }
    return JSON.parse(raw);
  }

  function saveState(state) {
    state.groups = state.groups.map((group) => {
      const filled = state.schedules.filter((item) => item.kelompok_id === group.id).length;
      const outgoingTemp = state.tempSchedules.filter((item) => item.kelompok_asal_id === group.id && item.tanggal_pindah >= todayIso()).length;
      const incomingTemp = state.tempSchedules.filter((item) => item.kelompok_tujuan_id === group.id && item.tanggal_pindah >= todayIso()).length;
      return { ...group, slot_tersisa: Math.max(0, Number(group.kapasitas) - filled + outgoingTemp - incomingTemp) };
    });
    localStorage.setItem(storageKey, JSON.stringify(state));
    return state;
  }

  function makeLocalService() {
    let state = saveState(loadState());
    const table = (name) => state[name] || [];
    const setTable = (name, value) => {
      state[name] = value;
      saveState(state);
    };

    const crud = (name) => ({
      list: async () => table(name),
      create: async (payload) => {
        const row = { id: uid(), ...payload, created_at: payload.created_at || new Date().toISOString() };
        setTable(name, [...table(name), row]);
        return row;
      },
      update: async (id, payload) => {
        const rows = table(name).map((row) => (row.id === id ? { ...row, ...payload } : row));
        setTable(name, rows);
        return rows.find((row) => row.id === id);
      },
      remove: async (id) => {
        setTable(name, table(name).filter((row) => row.id !== id));
      }
    });

    return {
      mode: "demo",
      isConfigured: false,
      getSession: async () => (state.auth.demo ? { user: { email: "demo@wulaoshi.local" } } : null),
      signIn: async () => {
        state.auth.demo = true;
        saveState(state);
        return { user: { email: "demo@wulaoshi.local" } };
      },
      signOut: async () => {
        state.auth.demo = false;
        saveState(state);
      },
      students: {
        ...crud("students"),
        remove: async (id) => {
          setTable("schedules", table("schedules").filter((row) => row.siswa_id !== id));
          setTable("attendance", table("attendance").filter((row) => row.siswa_id !== id));
          setTable("tempSchedules", table("tempSchedules").filter((row) => row.siswa_id !== id));
          setTable("students", table("students").filter((row) => row.id !== id));
        }
      },
      groups: {
        ...crud("groups"),
        create: async (payload) => crud("groups").create({ ...payload, slot_tersisa: Number(payload.kapasitas) }),
        remove: async (id) => {
          setTable("schedules", table("schedules").filter((row) => row.kelompok_id !== id));
          setTable("attendance", table("attendance").filter((row) => row.kelompok_id !== id));
          setTable("tempSchedules", table("tempSchedules").filter((row) => row.kelompok_asal_id !== id && row.kelompok_tujuan_id !== id));
          setTable("groups", table("groups").filter((row) => row.id !== id));
        }
      },
      schedules: crud("schedules"),
      tempSchedules: crud("tempSchedules"),
      attendance: {
        list: async () => table("attendance"),
        toggle: async ({ siswa_id, kelompok_id, tanggal }) => {
          const existing = table("attendance").find((row) => row.siswa_id === siswa_id && row.kelompok_id === kelompok_id && row.tanggal === tanggal);
          if (existing) {
            setTable("attendance", table("attendance").filter((row) => row.id !== existing.id));
            return null;
          }
          return crud("attendance").create({ siswa_id, kelompok_id, tanggal, hadir: true });
        }
      },
      receipts: {
        ...crud("receipts"),
        create: async (payload) => crud("receipts").create({ ...payload, expired_at: new Date(Date.now() + 14 * 86400000).toISOString() })
      }
    };
  }

  function makeSupabaseService() {
    const client = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    const unwrap = async (query) => {
      const { data, error } = await query;
      if (error) throw error;
      return data;
    };
    const mapPayload = (payload) => Object.fromEntries(Object.entries(payload).filter(([, value]) => value !== undefined));
    const tableApi = (tableName) => ({
      list: () => unwrap(client.from(tableName).select("*").order("created_at", { ascending: true })),
      create: (payload) => unwrap(client.from(tableName).insert(mapPayload(payload)).select("*").single()),
      update: (id, payload) => unwrap(client.from(tableName).update(mapPayload(payload)).eq("id", id).select("*").single()),
      remove: (id) => unwrap(client.from(tableName).delete().eq("id", id))
    });

    return {
      mode: "supabase",
      isConfigured: true,
      getSession: async () => {
        const { data } = await client.auth.getSession();
        return data.session;
      },
      signIn: async ({ email, password }) => {
        const { data, error } = await client.auth.signInWithPassword({ email, password });
        if (error) throw error;
        return data.session;
      },
      signOut: async () => {
        const { error } = await client.auth.signOut();
        if (error) throw error;
      },
      students: tableApi("siswa"),
      groups: tableApi("kelompok"),
      schedules: tableApi("jadwal"),
      tempSchedules: tableApi("jadwal_sementara"),
      receipts: tableApi("kwitansi"),
      attendance: {
        list: () => unwrap(client.from("kehadiran").select("*").order("tanggal", { ascending: true })),
        toggle: async ({ siswa_id, kelompok_id, tanggal }) => {
          const existing = await unwrap(
            client
              .from("kehadiran")
              .select("*")
              .eq("siswa_id", siswa_id)
              .eq("kelompok_id", kelompok_id)
              .eq("tanggal", tanggal)
              .maybeSingle()
          );
          if (existing) {
            await unwrap(client.from("kehadiran").delete().eq("id", existing.id));
            return null;
          }
          return unwrap(client.from("kehadiran").insert({ siswa_id, kelompok_id, tanggal, hadir: true }).select("*").single());
        }
      }
    };
  }

  window.WuStore = hasSupabaseConfig && window.supabase ? makeSupabaseService() : makeLocalService();
})();
