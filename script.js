
"use strict";

/* =========================================================
   DIVI-64 | RPIS
   Sistema de Reclutamiento e Integración de Personal
   ========================================================= */

const STORAGE_KEY = "DIVI64_RPIS_DATABASE_V1";

const $ = (id) => document.getElementById(id);

const today = () => new Date().toISOString().slice(0, 10);

const uid = (prefix = "REG") =>
    `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const escapeHTML = (value) =>
    String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);

function emptyDatabase() {
    return {
        version: 1,
        accounts: [],
        applications: [],
        candidates: [],
        instructors: [],
        sessions: [],
        strikes: [],
        medals: [],
        graduations: [],
        incorporations: [],
        activity: [],
        recoveries: [],
        settings: {
            quotaAmount: 0,
            quotaPeriod: "weekly"
        }
    };
}

let db = emptyDatabase();
let currentUser = null;
let selectedApplicationId = null;
let selectedCandidateId = null;
let selectedRecoveryUsername = null;


/* =========================================================
   ALMACENAMIENTO Y SEGURIDAD DE CONTRASEÑAS
   ========================================================= */

function saveDatabase() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

function loadDatabase() {
    try {
        const saved = localStorage.getItem(STORAGE_KEY);

        if (saved) {
            const parsed = JSON.parse(saved);

            db = {
                ...emptyDatabase(),
                ...parsed,
                settings: {
                    ...emptyDatabase().settings,
                    ...(parsed.settings || {})
                }
            };
        }
    } catch (error) {
        console.error("No se pudieron cargar los datos:", error);
        db = emptyDatabase();
    }
}

async function hashPassword(password, salt) {
    if (!window.crypto?.subtle) {
        throw new Error(
            "El navegador no permite la verificación segura de contraseñas."
        );
    }

    const encoder = new TextEncoder();
    const data = encoder.encode(`${salt}:${password}`);

    const digest = await crypto.subtle.digest("SHA-256", data);

    return Array.from(new Uint8Array(digest))
        .map(byte => byte.toString(16).padStart(2, "0"))
        .join("");
}

async function createPasswordRecord(password) {
    const salt = Array.from(crypto.getRandomValues(new Uint8Array(16)))
        .map(byte => byte.toString(16).padStart(2, "0"))
        .join("");

    return {
        salt,
        hash: await hashPassword(password, salt)
    };
}

async function verifyPassword(password, account) {
    const hash = await hashPassword(password, account.salt);
    return hash === account.passwordHash;
}

async function createAccount({
    username,
    password,
    role,
    firstName = "",
    lastName = "",
    rank = ""
}) {
    username = username.trim();

    if (!username || !password) {
        throw new Error("Debes completar usuario y contraseña.");
    }

    if (db.accounts.some(account =>
        account.username.toLowerCase() === username.toLowerCase()
    )) {
        throw new Error("Ese nombre de usuario ya está registrado.");
    }

    const passwordRecord = await createPasswordRecord(password);

    const account = {
        id: uid("ACC"),
        username,
        role,
        firstName,
        lastName,
        rank,
        active: true,
        salt: passwordRecord.salt,
        passwordHash: passwordRecord.hash,
        createdAt: new Date().toISOString()
    };

    db.accounts.push(account);

    if (role === "instructor") {
        db.instructors.push({
            accountId: account.id,
            rank,
            active: true
        });
    }

    saveDatabase();
    return account;
}

function accountById(id) {
    return db.accounts.find(account => account.id === id);
}

function instructorName(accountId) {
    const account = accountById(accountId);
    return account
        ? `${account.firstName} ${account.lastName}`.trim() || account.username
        : "Personal no identificado";
}

function logActivity(action, details = "") {
    db.activity.unshift({
        id: uid("LOG"),
        action,
        details,
        accountId: currentUser?.id || null,
        username: currentUser?.username || "Sistema",
        date: new Date().toISOString()
    });

    saveDatabase();
}

function showMessage(message, type = "success", parent = null) {
    const target = parent || $("main-content");

    if (!target) return;

    const box = document.createElement("div");
    box.className = `${type}-message`;
    box.textContent = message;

    target.prepend(box);

    setTimeout(() => box.remove(), 6000);
}


/* =========================================================
   CUENTAS INICIALES
   ========================================================= */

async function initializeAccounts() {
    if (db.accounts.length > 0) return;

    await createAccount({
        username: "COS-OVERSEER",
        password: "D64-COS#9vR!27Kp",
        role: "cos",
        firstName: "Comandante",
        lastName: "Senior",
        rank: "COS"
    });

    await createAccount({
        username: "D64-INST-001",
        password: "Inst#64-Xp82!Lm",
        role: "instructor",
        firstName: "Instructor",
        lastName: "Senior",
        rank: "Instructor sénior"
    });

    await createAccount({
        username: "D64-INST-002",
        password: "Inst#64-Qw39!Rt",
        role: "instructor",
        firstName: "Instructor",
        lastName: "General",
        rank: "Instructor"
    });

    logActivity("Inicialización", "Cuentas iniciales creadas.");
}


/* =========================================================
   NAVEGACIÓN
   ========================================================= */

function showView(viewId) {
    document.querySelectorAll(".view").forEach(view => {
        view.classList.toggle("active", view.id === viewId);
    });

    window.scrollTo({ top: 0, behavior: "smooth" });
}

function setupNavigation() {
    document.querySelectorAll("[data-view]").forEach(button => {
        button.addEventListener("click", () => {
            const view = button.dataset.view;

            if (view === "application-view" ||
                view === "process-view" ||
                view === "staff-login-view") {
                showView(view);
            }
        });
    });

    document.querySelectorAll("[data-panel]").forEach(button => {
        button.addEventListener("click", () => {
            const panelId = button.dataset.panel;
            const parent = button.closest(".content-container");

            parent.querySelectorAll(".dashboard-panel").forEach(panel => {
                panel.classList.toggle("active", panel.id === panelId);
            });

            parent.querySelectorAll("[data-panel]").forEach(item => {
                item.classList.toggle("active", item === button);
            });
        });
    });

    $("logout-button")?.addEventListener("click", logout);
}


/* =========================================================
   INICIO Y CIERRE DE SESIÓN
   ========================================================= */

$("staff-login-form")?.addEventListener("submit", async event => {
    event.preventDefault();

    const form = event.currentTarget;
    const username = form.username.value.trim();
    const password = form.password.value;

    try {
        const account = db.accounts.find(item =>
            item.username.toLowerCase() === username.toLowerCase()
        );

        if (!account || !account.active ||
            !(await verifyPassword(password, account))) {
            showMessage("Credenciales incorrectas o cuenta desactivada.", "error");
            return;
        }

        currentUser = account;
        logActivity("Inicio de sesión", account.username);

        form.reset();
        enterAccount();
    } catch (error) {
        showMessage(error.message, "error");
    }
});

function enterAccount() {
    $("header-user").textContent =
        `${currentUser.firstName} ${currentUser.lastName}`.trim()
        || currentUser.username;

    $("logout-button").hidden = false;

    if (currentUser.role === "cos") {
        showView("cos-view");
        renderCOS();
    } else if (currentUser.role === "instructor") {
        showView("instructor-view");
        renderInstructor();
    } else if (currentUser.role === "candidate") {
        showView("candidate-view");
        renderCandidate();
    }
}

function logout() {
    if (currentUser) {
        logActivity("Cierre de sesión", currentUser.username);
    }

    currentUser = null;
    selectedApplicationId = null;
    selectedCandidateId = null;

    $("header-user").textContent = "Acceso público";
    $("logout-button").hidden = true;

    showView("application-view");
}


/* =========================================================
   SOLICITUD DE INGRESO
   ========================================================= */

const correctAnswers = {
    q1: "a",
    q2: "b",
    q3: "b",
    q4: "c",
    q5: "a",
    q6: "b",
    q7: "c",
    q8: "a",
    q9: "b",
    q10: "c",
    q11: "a",
    q12: "b",
    q13: "a",
    q14: "c",
    q15: "b"
};

$("application-form")?.addEventListener("submit", event => {
    event.preventDefault();

    const form = event.currentTarget;
    const data = new FormData(form);

    let testScore = 0;
    const answers = {};

    for (let i = 1; i <= 15; i++) {
        const question = `q${i}`;
        const answer = data.get(question);

        answers[question] = answer;

        if (answer === correctAnswers[question]) {
            testScore += 1;
        } else {
            testScore -= 0.5;
        }
    }

    const application = {
        id: uid("APP"),
        firstName: data.get("firstName").trim(),
        lastName: data.get("lastName").trim(),
        motivation: data.get("motivation").trim(),

        written: Array.from({ length: 5 }, (_, i) =>
            data.get(`written${i + 1}`).trim()
        ),

        testAnswers: answers,
        testScore: Math.max(0, testScore),

        situational: Array.from({ length: 5 }, (_, i) =>
            data.get(`situation${i + 1}`).trim()
        ),

        writtenGrades: Array(5).fill(null),
        situationalGrades: Array(5).fill(null),

        status: "pending",
        submittedAt: new Date().toISOString(),
        reviewedBy: null,
        totalScore: null
    };

    db.applications.push(application);
    saveDatabase();

    logActivity(
        "Solicitud recibida",
        `${application.firstName} ${application.lastName}`
    );

    form.reset();

    form.innerHTML = `
        <div class="success-message">
            <h3>Solicitud presentada correctamente</h3>
            <p>
                Tu candidatura ha sido registrada. Un instructor
                deberá revisar tu evaluación.
            </p>
            <p>Identificador: ${escapeHTML(application.id)}</p>
        </div>
    `;
});


/* =========================================================
   CORRECCIÓN DE SOLICITUDES
   ========================================================= */

function renderApplicationList(containerId, filter = "all") {
    const container = $(containerId);
    if (!container) return;

    const search = $("application-search")?.value.toLowerCase() || "";

    const applications = db.applications.filter(application => {
        const name = `${application.firstName} ${application.lastName}`.toLowerCase();

        return (filter === "all" || application.status === filter) &&
            name.includes(search);
    });

    if (!applications.length) {
        container.innerHTML = "<p>No hay solicitudes para mostrar.</p>";
        return;
    }

    container.innerHTML = applications.map(application => `
        <div class="record-item">
            <div>
                <strong>${escapeHTML(application.firstName)} ${escapeHTML(application.lastName)}</strong>
                <small>${escapeHTML(application.id)} · ${new Date(application.submittedAt).toLocaleDateString("es-ES")}</small>
                <small>Estado: ${escapeHTML(application.status)}</small>
            </div>
            <button data-review="${escapeHTML(application.id)}">Revisar</button>
        </div>
    `).join("");

    container.querySelectorAll("[data-review]").forEach(button => {
        button.addEventListener("click", () => {
            openApplicationReview(button.dataset.review);
        });
    });
}

function gradeSelector(type, index, currentValue) {
    const options = type === "written"
        ? [
            ["5", "Correcta (+5 puntos)"],
            ["2.5", "Parcialmente correcta (+2,5 puntos)"],
            ["0", "Incorrecta (0 puntos)"]
        ]
        : [
            ["3", "Correcta (+3 puntos)"],
            ["1.5", "Parcialmente correcta (+1,5 puntos)"],
            ["0", "Incorrecta (0 puntos)"]
        ];

    return `
        <label>
            Pregunta ${index + 1}
            <select data-grade="${type}" data-index="${index}" required>
                <option value="">Seleccionar evaluación</option>
                ${options.map(([value, label]) => `
                    <option value="${value}"
                        ${Number(currentValue) === Number(value) && currentValue !== null ? "selected" : ""}>
                        ${label}
                    </option>
                `).join("")}
            </select>
        </label>
    `;
}

function openApplicationReview(id) {
    const application = db.applications.find(item => item.id === id);
    if (!application) return;

    selectedApplicationId = id;

    $("application-review").hidden = false;

    $("application-answers").innerHTML = `
        <div class="standard-panel">
            <h4>${escapeHTML(application.firstName)} ${escapeHTML(application.lastName)}</h4>
            <p>Identificador: ${escapeHTML(application.id)}</p>
            <p><strong>Motivación:</strong> ${escapeHTML(application.motivation)}</p>
        </div>

        <h4>Fase I — Razonamiento escrito</h4>
        ${application.written.map((answer, i) => `
            <div class="question">
                <strong>Pregunta ${i + 1}</strong>
                <p>${escapeHTML(answer)}</p>
            </div>
        `).join("")}

        <h4>Fase II — Prueba de conocimientos</h4>
        <p>Resultado automático: ${application.testScore} / 15</p>
        <div>
            ${Object.entries(application.testAnswers).map(([key, answer]) => `
                <p>${key.toUpperCase()}: ${answer.toUpperCase()}
                ${answer === correctAnswers[key] ? "✓" : "✗"}</p>
            `).join("")}
        </div>

        <h4>Fase III — Evaluación situacional</h4>
        ${application.situational.map((answer, i) => `
            <div class="question">
                <strong>Situación ${i + 1}</strong>
                <p>${escapeHTML(answer)}</p>
            </div>
        `).join("")}
    `;

    $("written-grading").innerHTML = application.written
        .map((_, i) => gradeSelector("written", i, application.writtenGrades[i]))
        .join("");

    $("situational-grading").innerHTML = application.situational
        .map((_, i) => gradeSelector("situational", i, application.situationalGrades[i]))
        .join("");

    calculateApplicationReview();
}

function calculateApplicationReview() {
    const writtenSelectors = document.querySelectorAll('[data-grade="written"]');
    const situationalSelectors = document.querySelectorAll('[data-grade="situational"]');

    const written = Array.from(writtenSelectors)
        .reduce((sum, item) => sum + (Number(item.value) || 0), 0);

    const situational = Array.from(situationalSelectors)
        .reduce((sum, item) => sum + (Number(item.value) || 0), 0);

    const application = db.applications.find(item => item.id === selectedApplicationId);
    if (!application) return;

    const total = written + application.testScore + situational;

    $("application-score").innerHTML = `
        <div class="standard-panel">
            <h4>Resultado provisional</h4>
            <p>Fase I: ${written.toFixed(1)} / 25</p>
            <p>Fase II: ${application.testScore.toFixed(1)} / 15</p>
            <p>Fase III: ${situational.toFixed(1)} / 15</p>
            <strong>Total: ${total.toFixed(1)} / 55 puntos</strong>
            <p>${total >= 27.5 ? "Alcanza el mínimo de aprobado." : "No alcanza el mínimo de aprobado."}</p>
        </div>
    `;
}

document.addEventListener("change", event => {
    if (event.target.matches("[data-grade]")) {
        calculateApplicationReview();
    }
});

$("save-application-review")?.addEventListener("click", () => {
    if (!currentUser || !["cos", "instructor"].includes(currentUser.role)) return;

    const application = db.applications.find(item =>
        item.id === selectedApplicationId
    );

    if (!application) return;

    const written = Array.from(document.querySelectorAll('[data-grade="written"]'));
    const situational = Array.from(document.querySelectorAll('[data-grade="situational"]'));

    if ([...written, ...situational].some(item => item.value === "")) {
        showMessage("Debes corregir todas las respuestas.", "error");
        return;
    }

    application.writtenGrades = written.map(item => Number(item.value));
    application.situationalGrades = situational.map(item => Number(item.value));

    const writtenScore = application.writtenGrades.reduce((a, b) => a + b, 0);
    const situationalScore = application.situationalGrades.reduce((a, b) => a + b, 0);

    application.totalScore = writtenScore + application.testScore + situationalScore;
    application.status = application.totalScore >= 27.5 ? "approved" : "rejected";
    application.reviewedBy = currentUser.id;
    application.reviewedAt = new Date().toISOString();

    if (application.status === "approved" &&
        !db.candidates.some(item => item.applicationId === application.id)) {

        db.candidates.push({
            id: uid("CAN"),
            applicationId: application.id,
            firstName: application.firstName,
            lastName: application.lastName,
            accountId: null,
            status: "approved",
            points: 0,
            validatedDays: [],
            sessions: [],
            strikes: [],
            medals: [],
            instructorId: currentUser.id,
            createdAt: new Date().toISOString()
        });
    }

    saveDatabase();

    logActivity(
        "Solicitud evaluada",
        `${application.firstName} ${application.lastName}: ${application.totalScore}/55 (${application.status})`
    );

    showMessage("Evaluación guardada correctamente.");
    $("application-review").hidden = true;

    renderInstructor();
    renderCOS();
});


/* =========================================================
   ASPIRANTES Y CREACIÓN DE CUENTAS
   ========================================================= */

function candidateById(id) {
    return db.candidates.find(candidate => candidate.id === id);
}

function candidateForAccount(accountId) {
    return db.candidates.find(candidate => candidate.accountId === accountId);
}

function renderCandidateList(containerId) {
    const container = $(containerId);
    if (!container) return;

    const search = (
        $("candidate-search")?.value ||
        $("cos-personnel-search")?.value ||
        ""
    ).toLowerCase();

    const candidates = db.candidates.filter(candidate =>
        `${candidate.firstName} ${candidate.lastName}`.toLowerCase().includes(search)
    );

    container.innerHTML = candidates.length
        ? candidates.map(candidate => `
            <div class="record-item">
                <div>
                    <strong>${escapeHTML(candidate.firstName)} ${escapeHTML(candidate.lastName)}</strong>
                    <small>${escapeHTML(candidate.id)} · ${candidate.validatedDays.length}/91 días</small>
                    <small>${escapeHTML(candidate.status)}</small>
                </div>
                <button data-candidate="${escapeHTML(candidate.id)}">Abrir expediente</button>
            </div>
        `).join("")
        : "<p>No hay aspirantes registrados.</p>";

    container.querySelectorAll("[data-candidate]").forEach(button => {
        button.addEventListener("click", () => {
            selectedCandidateId = button.dataset.candidate;
            renderManagedCandidate();
        });
    });
}

function renderManagedCandidate() {
    const candidate = candidateById(selectedCandidateId);
    if (!candidate) return;

    const panel = $("candidate-management") || $("cos-personnel-record");
    if (panel) panel.hidden = false;

    const target = $("managed-candidate-profile") || $("cos-personnel-details");
    if (!target) return;

    target.innerHTML = `
        <p><strong>Nombre:</strong> ${escapeHTML(candidate.firstName)} ${escapeHTML(candidate.lastName)}</p>
        <p><strong>Identificador:</strong> ${escapeHTML(candidate.id)}</p>
        <p><strong>Estado:</strong> ${escapeHTML(candidate.status)}</p>
        <p><strong>Puntos:</strong> ${candidate.points}</p>
        <p><strong>Días validados:</strong> ${candidate.validatedDays.length}/91</p>
        <p><strong>Sesiones:</strong> ${candidate.sessions.length}</p>
        <p><strong>Strikes:</strong> ${candidate.strikes.length}</p>
        <p><strong>Medallas:</strong> ${candidate.medals.length}</p>
    `;

    $("create-candidate-account")?.toggleAttribute("disabled", !!candidate.accountId);
}

$("create-candidate-account")?.addEventListener("click", async () => {
    if (currentUser?.role !== "cos" && currentUser?.role !== "instructor") return;

    const candidate = candidateById(selectedCandidateId);
    if (!candidate || candidate.accountId) return;

    const username = prompt("Introduce el nombre de usuario del aspirante:");
    if (!username) return;

    const password = prompt("Introduce la contraseña inicial:");
    if (!password) return;

    try {
        const account = await createAccount({
            username,
            password,
            role: "candidate",
            firstName: candidate.firstName,
            lastName: candidate.lastName
        });

        candidate.accountId = account.id;
        candidate.status = "training";
        candidate.instructorId = currentUser.id;

        saveDatabase();
        logActivity("Cuenta de aspirante creada", username);

        showMessage("Cuenta creada correctamente.");
        renderInstructor();
        renderCOS();
        renderManagedCandidate();
    } catch (error) {
        showMessage(error.message, "error");
    }
});


/* =========================================================
   ENTRENAMIENTO Y SESIONES
   ========================================================= */

function sessionCountOnDate(candidate, date) {
    return candidate.sessions.filter(session => session.date === date).length;
}

function validateSession(candidate, date, observations = "") {
    if (!candidate) throw new Error("Selecciona un aspirante.");

    if (!date) throw new Error("Selecciona una fecha.");

    if (date > today()) {
        throw new Error("No se pueden validar sesiones futuras.");
    }

    const existing = sessionCountOnDate(candidate, date);

    if (existing >= 2) {
        throw new Error("Este aspirante ya tiene dos sesiones validadas ese día.");
    }

    if (candidate.validatedDays.includes(date)) {
        // Se permite una segunda sesión, pero no se vuelve a contar el día.
    }

    if (candidate.validatedDays.length >= 91) {
        throw new Error("El aspirante ya ha completado los 91 días.");
    }

    const session = {
        id: uid("SES"),
        candidateId: candidate.id,
        date,
        sessionNumber: existing + 1,
        points: 5,
        observations,
        instructorId: currentUser.id,
        createdAt: new Date().toISOString(),
        valid: true
    };

    candidate.sessions.push(session);

    if (!candidate.validatedDays.includes(date)) {
        candidate.validatedDays.push(date);
        candidate.validatedDays.sort();
    }

    candidate.points += 5;

    if (candidate.validatedDays.length >= 91) {
        candidate.status = "graduation-pending";
    }

    saveDatabase();

    logActivity(
        "Sesión validada",
        `${candidate.firstName} ${candidate.lastName} · ${date} · +5 puntos`
    );

    return session;
}

$("validate-training-session")?.addEventListener("click", () => {
    const candidate = candidateById($("training-candidate").value);

    try {
        const session = validateSession(
            candidate,
            $("training-date").value,
            $("training-observations").value
        );

        showMessage(`Sesión validada. Se han añadido 5 puntos. Sesión ${session.sessionNumber}.`);

        $("training-observations").value = "";
        renderInstructor();
        renderCOS();
    } catch (error) {
        showMessage(error.message, "error");
    }
});

function fillCandidateSelect(id) {
    const select = $(id);
    if (!select) return;

    const previous = select.value;

    select.innerHTML = `
        <option value="">Seleccionar aspirante</option>
        ${db.candidates.map(candidate => `
            <option value="${escapeHTML(candidate.id)}">
                ${escapeHTML(candidate.firstName)} ${escapeHTML(candidate.lastName)}
            </option>
        `).join("")}
    `;

    if (db.candidates.some(candidate => candidate.id === previous)) {
        select.value = previous;
    }
}

function renderTrainingHistory(containerId, candidate = null) {
    const container = $(containerId);
    if (!container) return;

    const sessions = candidate
        ? candidate.sessions
        : db.sessions.concat(db.candidates.flatMap(item => item.sessions));

    const sorted = [...sessions].sort((a, b) =>
        new Date(b.createdAt) - new Date(a.createdAt)
    );

    container.innerHTML = sorted.length
        ? sorted.map(session => {
            const owner = candidate || candidateById(session.candidateId);

            return `
                <div class="record-item">
                    <div>
                        <strong>${escapeHTML(owner?.firstName || "")} ${escapeHTML(owner?.lastName || "")}</strong>
                        <small>${escapeHTML(session.date)} · Sesión ${session.sessionNumber}</small>
                        <small>Instructor: ${escapeHTML(instructorName(session.instructorId))}</small>
                    </div>
                    <strong>+${session.points} puntos</strong>
                </div>
            `;
        }).join("")
        : "<p>No hay sesiones registradas.</p>";
}


/* =========================================================
   PUNTOS Y STRIKES
   ========================================================= */

function issueStrike(candidate, points, observations) {
    if (!candidate) throw new Error("Selecciona un aspirante.");

    if (!observations.trim()) {
        throw new Error("Debes introducir una observación.");
    }

    const strike = {
        id: uid("STR"),
        candidateId: candidate.id,
        points: Number(points),
        observations,
        instructorId: currentUser.id,
        date: new Date().toISOString(),
        valid: true
    };

    candidate.points -= Number(points);
    candidate.strikes.push(strike);
    db.strikes.push(strike);

    saveDatabase();

    logActivity(
        "Strike registrado",
        `${candidate.firstName} ${candidate.lastName} · -${points} puntos`
    );
}

$("issue-strike")?.addEventListener("click", () => {
    try {
        issueStrike(
            candidateById($("strike-candidate").value),
            $("strike-value").value,
            $("strike-observations").value
        );

        $("strike-observations").value = "";
        showMessage("Strike registrado correctamente.");
        renderInstructor();
        renderCOS();
    } catch (error) {
        showMessage(error.message, "error");
    }
});

function renderStrikeHistory(containerId, candidate = null) {
    const container = $(containerId);
    if (!container) return;

    const strikes = candidate
        ? candidate.strikes
        : db.strikes.filter(strike => strike.valid);

    container.innerHTML = strikes.length
        ? strikes.map(strike => {
            const owner = candidate || candidateById(strike.candidateId);

            return `
                <div class="record-item">
                    <div>
                        <strong>${escapeHTML(owner?.firstName || "")} ${escapeHTML(owner?.lastName || "")}</strong>
                        <small>${escapeHTML(strike.observations)}</small>
                        <small>${new Date(strike.date).toLocaleString("es-ES")}</small>
                    </div>
                    <strong>-${strike.points} puntos</strong>
                </div>
            `;
        }).join("")
        : "<p>No hay strikes registrados.</p>";
}


/* =========================================================
   MEDALLAS
   ========================================================= */

const medalCatalogue = [
    {
        id: 1,
        name: "Distinguished Performance Medal",
        description: "Reconocimiento al rendimiento destacado."
    },
    {
        id: 2,
        name: "Academic Excellence Medal",
        description: "Reconocimiento a la excelencia en conocimientos."
    },
    {
        id: 3,
        name: "Outstanding Dedication Medal",
        description: "Reconocimiento a la dedicación sobresaliente."
    },
    {
        id: 4,
        name: "Exemplary Conduct Medal",
        description: "Reconocimiento a una conducta ejemplar."
    },
    {
        id: 5,
        name: "Discipline & Integrity Medal",
        description: "Reconocimiento a la disciplina y la integridad."
    },
    {
        id: 6,
        name: "Cooperation Medal",
        description: "Reconocimiento a la cooperación."
    },
    {
        id: 7,
        name: "Basic Training Graduate Medal",
        description: "Reconocimiento a la finalización del entrenamiento básico."
    },
    {
        id: 8,
        name: "Perfect Attendance Medal",
        description: "Reconocimiento a la asistencia perfecta."
    },
    {
        id: 9,
        name: "Perseverance Medal",
        description: "Reconocimiento a la perseverancia."
    },
    {
        id: 10,
        name: "Leadership Potential Medal",
        description: "Reconocimiento al potencial de liderazgo."
    },
    {
        id: 11,
        name: "Exceptional Merit Medal",
        description: "Reconocimiento al mérito excepcional."
    },
    {
        id: 12,
        name: "COS Grand Distinction",
        description: "Distinción exclusiva concedida por el COS."
    }
];

function renderMedalOptions() {
    const select = $("medal-selection");
    if (!select) return;

    select.innerHTML = `
        <option value="">Seleccionar medalla</option>
        ${medalCatalogue.map(medal => `
            <option value="${medal.id}">
                ${escapeHTML(medal.name)}
            </option>
        `).join("")}
    `;
}

$("medal-selection")?.addEventListener("change", () => {
    const medal = medalCatalogue.find(item =>
        item.id === Number($("medal-selection").value)
    );

    $("medal-description").innerHTML = medal
        ? `<div class="information-panel">
            <h4>${escapeHTML(medal.name)}</h4>
            <p>${escapeHTML(medal.description)}</p>
           </div>`
        : "";
});

function grantMedal(candidate, medalId) {
    if (!candidate) throw new Error("Selecciona un aspirante.");

    const medal = medalCatalogue.find(item => item.id === Number(medalId));
    if (!medal) throw new Error("Selecciona una medalla válida.");

    if (medal.id === 12 && currentUser.role !== "cos") {
        throw new Error("Esta medalla es exclusiva del COS.");
    }

    if (candidate.medals.some(item => item.medalId === medal.id)) {
        throw new Error("El aspirante ya tiene esta medalla.");
    }

    const award = {
        id: uid("MED"),
        medalId: medal.id,
        name: medal.name,
        description: medal.description,
        candidateId: candidate.id,
        instructorId: currentUser.id,
        date: new Date().toISOString()
    };

    candidate.medals.push(award);
    db.medals.push(award);

    saveDatabase();

    logActivity(
        "Medalla concedida",
        `${medal.name} · ${candidate.firstName} ${candidate.lastName}`
    );
}

$("grant-medal")?.addEventListener("click", () => {
    try {
        const candidate = candidateById($("medal-candidate").value);
        const medalId = $("medal-selection").value;

        const medal = medalCatalogue.find(item => item.id === Number(medalId));

        if (!medal) throw new Error("Selecciona una medalla.");

        if (!confirm(`¿Conceder ${medal.name} a este aspirante?`)) return;

        grantMedal(candidate, medalId);

        showMessage("Medalla concedida correctamente.");
        $("medal-selection").value = "";
        $("medal-description").innerHTML = "";

        renderInstructor();
        renderCOS();
    } catch (error) {
        showMessage(error.message, "error");
    }
});


/* =========================================================
   GRADUACIÓN E INCORPORACIÓN
   ========================================================= */

function graduateCandidate(candidate) {
    if (!candidate || candidate.validatedDays.length < 91) {
        throw new Error("El aspirante todavía no ha completado los 91 días.");
    }

    if (candidate.status === "graduated" ||
        candidate.status === "incorporated") {
        throw new Error("Este aspirante ya ha sido graduado.");
    }

    candidate.status = "graduated";

    const graduation = {
        id: uid("GRAD"),
        candidateId: candidate.id,
        instructorId: currentUser.id,
        date: new Date().toISOString()
    };

    db.graduations.push(graduation);

    saveDatabase();
    logActivity("Graduación registrada", candidate.id);
}

function incorporateCandidate(candidate) {
    if (!candidate || candidate.status !== "graduated") {
        throw new Error("El aspirante debe estar graduado primero.");
    }

    candidate.status = "incorporated";

    db.incorporations.push({
        id: uid("INC"),
        candidateId: candidate.id,
        date: new Date().toISOString(),
        authorizedBy: currentUser.id
    });

    const medal = medalCatalogue.find(item => item.id === 7);

    if (!candidate.medals.some(item => item.medalId === 7)) {
        grantMedal(candidate, 7);
    }

    saveDatabase();
    logActivity("Incorporación oficial", candidate.id);
}


/* =========================================================
   CUOTAS DE INSTRUCTORES
   ========================================================= */

function instructorActivityPoints(accountId) {
    const period = db.settings.quotaPeriod;
    const now = new Date();

    return db.activity.filter(entry => {
        if (entry.accountId !== accountId ||
            entry.action !== "Sesión validada") return false;

        const date = new Date(entry.date);

        if (period === "weekly") {
            const start = new Date(now);
            start.setDate(now.getDate() - 7);
            return date >= start;
        }

        return date.getMonth() === now.getMonth() &&
            date.getFullYear() === now.getFullYear();
    }).length;
}

function renderQuotaOverview() {
    const container = $("cos-quota-overview");
    if (!container) return;

    const instructors = db.accounts.filter(account =>
        account.role === "instructor" && account.active
    );

    container.innerHTML = instructors.map(account => {
        const points = instructorActivityPoints(account.id);
        const quota = Number(db.settings.quotaAmount);
        const warning = quota > 0 && points < quota;

        return `
            <div class="record-item">
                <div>
                    <strong>${escapeHTML(account.firstName)} ${escapeHTML(account.lastName)}</strong>
                    <small>${escapeHTML(account.rank)}</small>
                    <small>${points} / ${quota} puntos de actividad</small>
                </div>
                <span class="${warning ? "status-warning" : "status-success"}">
                    ${warning ? "Cuota pendiente" : "Cuota alcanzada"}
                </span>
            </div>
        `;
    }).join("") || "<p>No hay instructores activos.</p>";
}

$("save-quota")?.addEventListener("click", () => {
    if (currentUser?.role !== "cos") return;

    const amount = Number($("quota-amount").value);
    const period = $("quota-period").value;

    if (!Number.isFinite(amount) || amount < 0) {
        showMessage("Introduce una cuota válida.", "error");
        return;
    }

    db.settings.quotaAmount = amount;
    db.settings.quotaPeriod = period;

    saveDatabase();
    logActivity("Cuota modificada", `${amount} puntos · ${period}`);

    showMessage("Cuota actualizada.");
    renderCOS();
});


/* =========================================================
   ADMINISTRACIÓN DE INSTRUCTORES
   ========================================================= */

$("create-instructor-form")?.addEventListener("submit", async event => {
    event.preventDefault();

    if (currentUser?.role !== "cos") return;

    const form = event.currentTarget;

    try {
        await createAccount({
            username: form.username.value,
            password: form.password.value,
            role: "instructor",
            firstName: form.firstName.value,
            lastName: form.lastName.value,
            rank: form.rank.value
        });

        logActivity("Instructor creado", form.username.value);
        form.reset();

        showMessage("Instructor creado correctamente.");
        renderCOS();
    } catch (error) {
        showMessage(error.message, "error");
    }
});

function renderInstructorAccounts() {
    const container = $("cos-instructor-list");
    if (!container) return;

    const instructors = db.accounts.filter(account =>
        account.role === "instructor"
    );

    container.innerHTML = instructors.map(account => `
        <div class="record-item">
            <div>
                <strong>${escapeHTML(account.firstName)} ${escapeHTML(account.lastName)}</strong>
                <small>${escapeHTML(account.username)} · ${escapeHTML(account.rank)}</small>
                <small>${account.active ? "Activo" : "Desactivado"}</small>
            </div>
            <button data-toggle-instructor="${escapeHTML(account.id)}">
                ${account.active ? "Desactivar" : "Activar"}
            </button>
        </div>
    `).join("");

    container.querySelectorAll("[data-toggle-instructor]").forEach(button => {
        button.addEventListener("click", () => {
            const account = accountById(button.dataset.toggleInstructor);
            if (!account || currentUser?.role !== "cos") return;

            account.active = !account.active;

            const instructor = db.instructors.find(item =>
                item.accountId === account.id
            );

            if (instructor) instructor.active = account.active;

            saveDatabase();
            logActivity("Estado de instructor modificado", account.username);
            renderCOS();
        });
    });
}


/* =========================================================
   RECUPERACIÓN DE CONTRASEÑAS COS
   ========================================================= */

$("credential-recovery-form")?.addEventListener("submit", async event => {
    event.preventDefault();

    if (currentUser?.role !== "cos") {
        showMessage("Acceso exclusivo del COS.", "error");
        return;
    }

    const form = event.currentTarget;
    const password = form.cosPassword.value;
    const username = form.targetUsername.value.trim();

    try {
        if (!(await verifyPassword(password, currentUser))) {
            showMessage("La contraseña del COS no es correcta.", "error");
            return;
        }

        const account = db.accounts.find(item =>
            item.username.toLowerCase() === username.toLowerCase()
        );

        if (!account || account.id === currentUser.id) {
            showMessage("No se ha encontrado la cuenta indicada.", "error");
            return;
        }

        selectedRecoveryUsername = account.username;

        $("recovery-account-panel").hidden = false;

        showMessage(
            `Identidad verificada. Cuenta seleccionada: ${account.username}`
        );
    } catch (error) {
        showMessage(error.message, "error");
    }
});

$("confirm-password-reset")?.addEventListener("click", async () => {
    if (currentUser?.role !== "cos") return;

    const password = $("recovery-new-password").value;
    const confirmation = $("recovery-confirm-password").value;

    if (!password || password.length < 8) {
        showMessage("La nueva contraseña debe tener al menos 8 caracteres.", "error");
        return;
    }

    if (password !== confirmation) {
        showMessage("Las contraseñas no coinciden.", "error");
        return;
    }

    const account = db.accounts.find(item =>
        item.username === selectedRecoveryUsername
    );

    if (!account) return;

    const record = await createPasswordRecord(password);

    account.salt = record.salt;
    account.passwordHash = record.hash;

    db.recoveries.push({
        id: uid("REC"),
        username: account.username,
        authorizedBy: currentUser.id,
        date: new Date().toISOString()
    });

    saveDatabase();

    logActivity(
        "Contraseña restablecida",
        `Cuenta afectada: ${account.username}`
    );

    selectedRecoveryUsername = null;

    $("recovery-account-panel").hidden = true;
    $("credential-recovery-form").reset();
    $("recovery-new-password").value = "";
    $("recovery-confirm-password").value = "";

    showMessage("Contraseña restablecida correctamente.");
});


/* =========================================================
   PANEL DEL ASPIRANTE
   ========================================================= */

function renderCandidate() {
    if (!currentUser) return;

    const candidate = candidateForAccount(currentUser.id);
    if (!candidate) {
        $("candidate-profile").innerHTML =
            "<p>No se ha encontrado un expediente asociado.</p>";
        return;
    }

    const progress = Math.min(100, candidate.validatedDays.length / 91 * 100);

    $("candidate-profile").innerHTML = `
        <h3>${escapeHTML(candidate.firstName)} ${escapeHTML(candidate.lastName)}</h3>
        <p>Identificador: ${escapeHTML(candidate.id)}</p>
    `;

    $("candidate-status").textContent = candidate.status;
    $("candidate-points").textContent = candidate.points;
    $("candidate-days").textContent = `${candidate.validatedDays.length} / 91`;
    $("candidate-sessions").textContent = candidate.sessions.length;

    $("candidate-progress-bar").style.width = `${progress}%`;
    $("candidate-progress-text").textContent =
        `${candidate.validatedDays.length} de 91 días validados (${progress.toFixed(1)}%)`;

    renderTrainingHistory("candidate-session-history", candidate);
    renderStrikeHistory("candidate-points-history", candidate);

    $("candidate-medals").innerHTML = candidate.medals.length
        ? candidate.medals.map(medal => `
            <div class="record-item">
                <div>
                    <strong>${escapeHTML(medal.name)}</strong>
                    <small>${escapeHTML(medal.description)}</small>
                    <small>${new Date(medal.date).toLocaleDateString("es-ES")}</small>
                </div>
            </div>
        `).join("")
        : "<p>Aún no se han concedido medallas.</p>";

    const application = db.applications.find(item =>
        item.id === candidate.applicationId
    );

    $("candidate-application-result").innerHTML = application
        ? `
            <p>Resultado: ${escapeHTML(application.status)}</p>
            <p>Puntuación: ${application.totalScore ?? "Pendiente"} / 55</p>
        `
        : "<p>No hay evaluación disponible.</p>";
}


/* =========================================================
   PANEL DEL INSTRUCTOR
   ========================================================= */

function renderInstructor() {
    if (!currentUser || currentUser.role !== "instructor") return;

    const assigned = db.candidates.filter(candidate =>
        candidate.instructorId === currentUser.id
    );

    $("pending-applications").textContent =
        db.applications.filter(app => app.status === "pending").length;

    $("assigned-candidates").textContent = assigned.length;

    $("validated-sessions").textContent =
        db.activity.filter(item =>
            item.accountId === currentUser.id &&
            item.action === "Sesión validada"
        ).length;

    $("instructor-activity-points").textContent =
        instructorActivityPoints(currentUser.id);

    $("my-activity-points").textContent =
        instructorActivityPoints(currentUser.id);

    $("my-activity-quota").textContent =
        `${db.settings.quotaAmount} (${db.settings.quotaPeriod})`;

    $("my-validated-sessions").textContent =
        db.activity.filter(item =>
            item.accountId === currentUser.id &&
            item.action === "Sesión validada"
        ).length;

    const quotaWarning = $("quota-warning");

    if (quotaWarning) {
        const quota = Number(db.settings.quotaAmount);
        const points = instructorActivityPoints(currentUser.id);

        quotaWarning.innerHTML = quota > 0 && points < quota
            ? `<div class="warning-message">Tu actividad está por debajo de la cuota establecida.</div>`
            : "";
    }

    renderApplicationList("applications-list");
    renderCandidateList("instructor-candidate-list");
    renderTrainingHistory("training-history");
    renderStrikeHistory("instructor-strike-history");

    fillCandidateSelect("training-candidate");
    fillCandidateSelect("strike-candidate");
    fillCandidateSelect("medal-candidate");

    $("my-instructor-history").innerHTML = db.activity
        .filter(item => item.accountId === currentUser.id)
        .map(item => `
            <div class="record-item">
                <div>
                    <strong>${escapeHTML(item.action)}</strong>
                    <small>${escapeHTML(item.details)}</small>
                    <small>${new Date(item.date).toLocaleString("es-ES")}</small>
                </div>
            </div>
        `).join("") || "<p>No hay actividad registrada.</p>";

    $("training-progress-list").innerHTML = assigned.map(candidate => `
        <div class="record-item">
            <div>
                <strong>${escapeHTML(candidate.firstName)} ${escapeHTML(candidate.lastName)}</strong>
                <small>${candidate.validatedDays.length}/91 días · ${candidate.sessions.length} sesiones</small>
            </div>
            <strong>${candidate.points} puntos</strong>
        </div>
    `).join("") || "<p>No hay aspirantes asignados.</p>";

    const activitySessions = db.candidates.flatMap(candidate =>
        candidate.sessions.filter(session =>
            session.instructorId === currentUser.id
        ).map(session => ({ ...session, candidate }))
    );

    $("training-history").innerHTML = activitySessions.map(session => `
        <div class="record-item">
            <div>
                <strong>${escapeHTML(session.candidate.firstName)} ${escapeHTML(session.candidate.lastName)}</strong>
                <small>${session.date} · Sesión ${session.sessionNumber}</small>
            </div>
            <strong>+${session.points}</strong>
        </div>
    `).join("") || "<p>No hay sesiones registradas.</p>";
}


/* =========================================================
   PANEL COS
   ========================================================= */

function renderCOS() {
    if (!currentUser || currentUser.role !== "cos") return;

    $("total-candidates").textContent = db.candidates.length;

    $("total-instructors").textContent =
        db.accounts.filter(account =>
            account.role === "instructor" && account.active
        ).length;

    $("cos-pending-applications").textContent =
        db.applications.filter(app => app.status === "pending").length;

    $("total-members").textContent =
        db.candidates.filter(candidate =>
            candidate.status === "incorporated"
        ).length;

    renderApplicationList("cos-application-list");
    renderCandidateList("cos-personnel-list");
    renderInstructorAccounts();
    renderQuotaOverview();
    renderTrainingHistory("cos-training-records");
    renderStrikeHistory("cos-points-overview");

    $("cos-recent-activity").innerHTML = db.activity.slice(0, 10).map(item => `
        <div class="record-item">
            <div>
                <strong>${escapeHTML(item.action)}</strong>
                <small>${escapeHTML(item.details)}</small>
                <small>${escapeHTML(item.username)} · ${new Date(item.date).toLocaleString("es-ES")}</small>
            </div>
        </div>
    `).join("") || "<p>No hay actividad registrada.</p>";

    $("cos-medal-catalogue").innerHTML = medalCatalogue.map(medal => `
        <div class="record-item">
            <div>
                <strong>${escapeHTML(medal.name)}</strong>
                <small>${escapeHTML(medal.description)}</small>
            </div>
            ${medal.id === 12 ? "<strong>Exclusiva COS</strong>" : ""}
        </div>
    `).join("");

    $("cos-medal-history").innerHTML = db.medals.map(medal => {
        const candidate = candidateById(medal.candidateId);

        return `
            <div class="record-item">
                <div>
                    <strong>${escapeHTML(medal.name)}</strong>
                    <small>${escapeHTML(candidate?.firstName || "")} ${escapeHTML(candidate?.lastName || "")}</small>
                    <small>Concedida por: ${escapeHTML(instructorName(medal.instructorId))}</small>
                </div>
            </div>
        `;
    }).join("") || "<p>No hay medallas concedidas.</p>";

    $("cos-history-list").innerHTML = db.activity.map(item => `
        <div class="record-item">
            <div>
                <strong>${escapeHTML(item.action)}</strong>
                <small>${escapeHTML(item.details)}</small>
                <small>${escapeHTML(item.username)} · ${new Date(item.date).toLocaleString("es-ES")}</small>
            </div>
        </div>
    `).join("");

    $("recovery-history").innerHTML = db.recoveries.map(item => `
        <div class="record-item">
            <div>
                <strong>${escapeHTML(item.username)}</strong>
                <small>${new Date(item.date).toLocaleString("es-ES")}</small>
            </div>
        </div>
    `).join("") || "<p>No hay recuperaciones registradas.</p>";

    $("cos-training-overview").innerHTML = db.candidates.map(candidate => `
        <div class="record-item">
            <div>
                <strong>${escapeHTML(candidate.firstName)} ${escapeHTML(candidate.lastName)}</strong>
                <small>${candidate.validatedDays.length}/91 días validados</small>
                <small>${candidate.sessions.length} sesiones</small>
            </div>
            <strong>${candidate.points} puntos</strong>
        </div>
    `).join("") || "<p>No hay registros de entrenamiento.</p>";

    $("cos-points-overview").innerHTML = db.candidates.map(candidate => `
        <div class="record-item">
            <div>
                <strong>${escapeHTML(candidate.firstName)} ${escapeHTML(candidate.lastName)}</strong>
                <small>${candidate.sessions.length} sesiones · ${candidate.strikes.length} strikes</small>
            </div>
            <strong>${candidate.points} puntos</strong>
        </div>
    `).join("") || "<p>No hay puntos registrados.</p>";

    $("quota-amount").value = db.settings.quotaAmount;
    $("quota-period").value = db.settings.quotaPeriod;

    $("cos-personnel-details").innerHTML =
        $("managed-candidate-profile")?.innerHTML || "";

    renderGraduation();
    renderIncorporation();
}


/* =========================================================
   ADMINISTRACIÓN DE EXPEDIENTES
   ========================================================= */

$("cos-adjust-points")?.addEventListener("click", () => {
    if (currentUser?.role !== "cos") return;

    const candidate = candidateById(selectedCandidateId);
    if (!candidate) return;

    const amount = Number(prompt("Introduce el ajuste de puntos. Usa negativo para descontar:"));

    if (!Number.isFinite(amount)) return;

    candidate.points += amount;

    logActivity(
        "Ajuste administrativo de puntos",
        `${candidate.firstName} ${candidate.lastName}: ${amount}`
    );

    saveDatabase();
    renderCOS();
    renderManagedCandidate();
});

$("cos-cancel-validation")?.addEventListener("click", () => {
    if (currentUser?.role !== "cos") return;

    const candidate = candidateById(selectedCandidateId);
    if (!candidate) return;

    const sessionId = prompt("Introduce el identificador de la sesión que deseas anular:");
    const session = candidate.sessions.find(item => item.id === sessionId && item.valid);

    if (!session) {
        showMessage("No se ha encontrado una sesión válida con ese identificador.", "error");
        return;
    }

    if (!confirm("¿Anular esta sesión? Se retirarán sus 5 puntos.")) return;

    session.valid = false;
    candidate.points -= 5;

    const remaining = candidate.sessions.filter(item =>
        item.date === session.date && item.valid
    );

    if (remaining.length === 0) {
        candidate.validatedDays = candidate.validatedDays.filter(date =>
            date !== session.date
        );
    }

    logActivity("Sesión anulada", session.id);
    saveDatabase();

    renderCOS();
    renderManagedCandidate();
});

$("cos-change-status")?.addEventListener("click", () => {
    if (currentUser?.role !== "cos") return;

    const candidate = candidateById(selectedCandidateId);
    if (!candidate) return;

    const status = prompt(
        "Nuevo estado:\napproved\ntraining\ngraduation-pending\ngraduated\nincorporated\nsuspended"
    );

    const allowed = [
        "approved",
        "training",
        "graduation-pending",
        "graduated",
        "incorporated",
        "suspended"
    ];

    if (!allowed.includes(status)) {
        showMessage("Estado no válido.", "error");
        return;
    }

    candidate.status = status;

    logActivity("Estado de expediente modificado", `${candidate.id}: ${status}`);
    saveDatabase();

    renderCOS();
    renderManagedCandidate();
});


/* =========================================================
   GRADUACIÓN
   ========================================================= */

function renderGraduation() {
    const pending = $("graduation-pending-list");
    const history = $("graduation-history");

    if (!pending || !history) return;

    const eligible = db.candidates.filter(candidate =>
        candidate.validatedDays.length >= 91 &&
        candidate.status === "graduation-pending"
    );

    pending.innerHTML = eligible.map(candidate => `
        <div class="record-item">
            <div>
                <strong>${escapeHTML(candidate.firstName)} ${escapeHTML(candidate.lastName)}</strong>
                <small>91 días completados</small>
            </div>
            <button data-graduate="${escapeHTML(candidate.id)}">Registrar graduación</button>
        </div>
    `).join("") || "<p>No hay aspirantes pendientes de graduación.</p>";

    pending.querySelectorAll("[data-graduate]").forEach(button => {
        button.addEventListener("click", () => {
            if (!["cos", "instructor"].includes(currentUser?.role)) return;

            try {
                graduateCandidate(candidateById(button.dataset.graduate));
                showMessage("Graduación registrada.");
                renderCOS();
            } catch (error) {
                showMessage(error.message, "error");
            }
        });
    });

    history.innerHTML = db.graduations.map(item => {
        const candidate = candidateById(item.candidateId);

        return `
            <div class="record-item">
                <div>
                    <strong>${escapeHTML(candidate?.firstName || "")} ${escapeHTML(candidate?.lastName || "")}</strong>
                    <small>${new Date(item.date).toLocaleDateString("es-ES")}</small>
                </div>
            </div>
        `;
    }).join("") || "<p>No hay graduaciones registradas.</p>";
}


/* =========================================================
   INCORPORACIÓN OFICIAL
   ========================================================= */

function renderIncorporation() {
    const container = $("incorporation-list");
    if (!container) return;

    const graduated = db.candidates.filter(candidate =>
        candidate.status === "graduated"
    );

    container.innerHTML = graduated.map(candidate => `
        <div class="record-item">
            <div>
                <strong>${escapeHTML(candidate.firstName)} ${escapeHTML(candidate.lastName)}</strong>
                <small>Graduación completada</small>
            </div>
            <button data-incorporate="${escapeHTML(candidate.id)}">Incorporar oficialmente</button>
        </div>
    `).join("") || "<p>No hay expedientes pendientes de incorporación.</p>";

    container.querySelectorAll("[data-incorporate]").forEach(button => {
        button.addEventListener("click", () => {
            if (currentUser?.role !== "cos") return;

            const candidate = candidateById(button.dataset.incorporate);

            try {
                incorporateCandidate(candidate);
                showMessage("Integrante incorporado oficialmente.");
                renderCOS();
            } catch (error) {
                showMessage(error.message, "error");
            }
        });
    });
}


/* =========================================================
   FILTROS Y BÚSQUEDAS
   ========================================================= */

$("application-filter")?.addEventListener("change", () => {
    renderApplicationList(
        currentUser?.role === "cos" ? "cos-application-list" : "applications-list",
        $("application-filter").value
    );
});

$("application-search")?.addEventListener("input", () => {
    renderApplicationList(
        currentUser?.role === "cos" ? "cos-application-list" : "applications-list",
        $("application-filter")?.value || "all"
    );
});

$("candidate-search")?.addEventListener("input", () => {
    renderCandidateList("instructor-candidate-list");
});

$("cos-personnel-search")?.addEventListener("input", () => {
    renderCandidateList("cos-personnel-list");
});

$("history-search")?.addEventListener("input", () => {
    const query = $("history-search").value.toLowerCase();

    document.querySelectorAll("#cos-history-list .record-item").forEach(item => {
        item.hidden = !item.textContent.toLowerCase().includes(query);
    });
});

$("history-filter")?.addEventListener("change", () => {
    const filter = $("history-filter").value;
    const categories = {
        accounts: ["Inicio de sesión", "Cierre de sesión", "Instructor creado", "Cuenta de aspirante creada"],
        training: ["Sesión validada", "Graduación registrada"],
        points: ["Strike registrado", "Ajuste administrativo de puntos"],
        medals: ["Medalla concedida"],
        recovery: ["Contraseña restablecida"]
    };

    document.querySelectorAll("#cos-history-list .record-item").forEach(item => {
        const action = item.querySelector("strong")?.textContent || "";
        item.hidden = filter !== "all" &&
            !(categories[filter] || []).includes(action);
    });
});


/* =========================================================
   INICIALIZACIÓN
   ========================================================= */

async function initializeRPIS() {
    loadDatabase();

    try {
        await initializeAccounts();
    } catch (error) {
        console.error("Error al inicializar las cuentas:", error);
    }

    setupNavigation();

    renderMedalOptions();

    $("staff-access")?.addEventListener("click", () => {
        showView("staff-login-view");
    });

    $("open-candidate-record")?.addEventListener("click", () => {
        if (selectedCandidateId) {
            showMessage("Expediente seleccionado.");
        }
    });

    $("cos-history-list")?.replaceChildren();

    console.info("DIVI-64 RPIS inicializado.");
}

initializeRPIS();
