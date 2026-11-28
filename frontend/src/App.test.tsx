import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const { mockProfile, mockStaffOrder, mockStaffInsert, mockRoleInsert, mockStaffUpdate, mockFunctionInvoke, mockAccessAccounts, mockUserMetadata, mockAvailableStaff } = vi.hoisted(() => ({
  mockProfile: { role: "administrador_principal", status: "ativo" },
  mockUserMetadata: {} as Record<string, string>,
  mockAvailableStaff: [] as Array<{ id: string; name: string; full_name: string; email: string; roles: string[] }>,
  mockAccessAccounts: [] as Array<{ id: string; display_name: string; email: string; role: string; status: string; staff_member_id?: string | null; created_at: string; last_sign_in_at: string }>,
  mockStaffOrder: vi.fn().mockResolvedValue({ data: [], error: null }),
  mockStaffInsert: vi.fn().mockResolvedValue({ data: { id: "staff-123" }, error: null }),
  mockRoleInsert: vi.fn().mockResolvedValue({ error: null }),
  mockStaffUpdate: vi.fn().mockResolvedValue({ error: null }),
  mockFunctionInvoke: vi.fn(async (name: string, options?: { body?: { action?: string; status?: string } }) => {
    if (name === "accept-staff-invite") mockProfile.status = "ativo";
    if (name === "manage-platform-access" && options?.body?.action === "list") {
      return { data: { accounts: mockAccessAccounts }, error: null };
    }
    if (name === "manage-platform-access" && options?.body?.action === "list_unlinked_staff") {
      return { data: { staff: mockAvailableStaff }, error: null };
    }
    return { data: { message: "Operação concluída." }, error: null };
  }),
}));

vi.mock("./lib/supabase", () => ({
  supabase: {
    from: vi.fn((table: string) => {
      if (table === "profiles") {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              single: vi.fn().mockResolvedValue({
                data: {
                  display_name: "Administrador de Teste",
                  role: mockProfile.role,
                  status: mockProfile.status,
                },
                error: null,
              }),
            })),
          })),
        };
      }
      if (table === "staff_members") {
        return {
          select: vi.fn(() => ({ order: mockStaffOrder })),
          insert: vi.fn(() => ({
            select: vi.fn(() => ({
              single: mockStaffInsert,
            })),
          })),
          update: vi.fn(() => ({ eq: mockStaffUpdate })),
        };
      }
      return {
        insert: mockRoleInsert,
        delete: vi.fn(() => ({
          eq: vi.fn(() => ({
            in: vi.fn().mockResolvedValue({ error: null }),
          })),
        })),
      };
    }),
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: "test-user", user_metadata: mockUserMetadata } } }, error: null }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signInWithPassword: vi.fn(),
      verifyOtp: vi.fn().mockResolvedValue({ data: { session: { user: { id: "test-user", user_metadata: mockUserMetadata } } }, error: null }),
      resetPasswordForEmail: vi.fn().mockResolvedValue({ error: null }),
      updateUser: vi.fn().mockResolvedValue({ data: { user: { id: "test-user" } }, error: null }),
      signOut: vi.fn(),
    },
    functions: {
      invoke: mockFunctionInvoke,
    },
    rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
  },
  testSupabaseConnection: vi.fn().mockResolvedValue(true),
}));

import App from "./App";
import { supabase } from "./lib/supabase";

afterEach(() => {
  cleanup();
  window.history.replaceState(null, document.title, window.location.pathname + window.location.search);
  vi.clearAllMocks();
  mockProfile.role = "administrador_principal";
  mockProfile.status = "ativo";
  mockAccessAccounts.length = 0;
  mockAvailableStaff.length = 0;
  for (const key of Object.keys(mockUserMetadata)) delete mockUserMetadata[key];
  mockStaffOrder.mockResolvedValue({ data: [], error: null });
  mockStaffInsert.mockResolvedValue({ data: { id: "staff-123" }, error: null });
  mockRoleInsert.mockResolvedValue({ error: null });
  mockStaffUpdate.mockResolvedValue({ error: null });
  mockFunctionInvoke.mockImplementation(async (name: string, options?: { body?: { action?: string; status?: string } }) => {
    if (name === "accept-staff-invite") mockProfile.status = "ativo";
    if (name === "manage-platform-access" && options?.body?.action === "list") {
      return { data: { accounts: mockAccessAccounts }, error: null };
    }
    if (name === "manage-platform-access" && options?.body?.action === "list_unlinked_staff") {
      return { data: { staff: mockAvailableStaff }, error: null };
    }
    return { data: { message: "Operação concluída." }, error: null };
  });
});

describe("plataforma de futsal", () => {
  it("apresenta ao Administrador apenas o painel inicial e as quatro áreas exclusivas", async () => {
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Centro de controlo" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Ferramentas exclusivas" })).toBeInTheDocument();
    const navigation = within(screen.getByRole("navigation"));
    expect(navigation.getByRole("button", { name: /Painel inicial/ })).toBeInTheDocument();
    for (const item of ["Gestão de acessos", "Configurações da plataforma", "Segurança e atividade", "Utilização e limites"]) {
      expect(navigation.getByRole("button", { name: new RegExp(item) })).toBeInTheDocument();
    }
    for (const item of ["Plantel", "Staff", "Competições", "Jogos", "Análise", "Treinos", "Biblioteca de vídeos", "Perfil da jogadora"]) {
      expect(navigation.queryByRole("button", { name: new RegExp(item) })).not.toBeInTheDocument();
    }
    expect(screen.queryByRole("heading", { name: "Áreas do projeto" })).not.toBeInTheDocument();
  });


  it("mostra os módulos desportivos ao Treinador Principal, sem ferramentas exclusivas de administração", async () => {
    mockProfile.role = "treinador_principal";
    render(<App />);
    await screen.findByRole("heading", { name: "Centro de controlo" });
    const navigation = within(screen.getByRole("navigation"));
    for (const item of ["Plantel", "Staff", "Competições", "Jogos", "Análise", "Treinos", "Biblioteca de vídeos", "Perfil da jogadora"]) {
      expect(navigation.getByRole("button", { name: new RegExp(item) })).toBeInTheDocument();
    }
    expect(navigation.queryByRole("button", { name: /Gestão de acessos/ })).not.toBeInTheDocument();
  });

  it("mostra ao Staff os módulos desportivos sem Perfil da jogadora nem ferramentas administrativas", async () => {
    mockProfile.role = "staff";
    render(<App />);
    await screen.findByRole("heading", { name: "Centro de controlo" });
    const navigation = within(screen.getByRole("navigation"));
    for (const item of ["Plantel", "Staff", "Competições", "Jogos", "Análise", "Treinos", "Biblioteca de vídeos"]) {
      expect(navigation.getByRole("button", { name: new RegExp(item) })).toBeInTheDocument();
    }
    expect(navigation.queryByRole("button", { name: /Perfil da jogadora/ })).not.toBeInTheDocument();
    expect(navigation.queryByRole("button", { name: /Gestão de acessos/ })).not.toBeInTheDocument();
  });

  it("apresenta o painel desportivo partilhado ao Treinador Principal, sem dados fictícios", async () => {
    mockProfile.role = "treinador_principal";
    render(<App />);
    expect(await screen.findByRole("heading", { level: 2, name: "Resumo da equipa" })).toBeInTheDocument();
    expect(screen.getByText("Próximo jogo")).toBeInTheDocument();
    expect(screen.getByText("Último resultado")).toBeInTheDocument();
    expect(screen.getByText("Próximos treinos")).toBeInTheDocument();
    expect(screen.getByText("Classificações")).toBeInTheDocument();
    expect(screen.getByText("Estatísticas coletivas")).toBeInTheDocument();
    expect(screen.getByText(/Não são apresentados zeros, estimativas ou estatísticas inventadas/)).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: /Staff/ }));
    expect(await screen.findByText("Não foram encontrados elementos.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Adicionar elemento/ })).toBeInTheDocument();
  });

  it("apresenta a mesma estrutura de painel ao Staff, sem conceder permissões de gestão", async () => {
    mockProfile.role = "staff";
    render(<App />);
    expect(await screen.findByRole("heading", { level: 2, name: "Resumo da equipa" })).toBeInTheDocument();
    expect(screen.getByText("Próximo jogo")).toBeInTheDocument();
    expect(screen.getByText("Destaques individuais")).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: /Staff/ }));
    expect(await screen.findByText("Não foram encontrados elementos.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Adicionar elemento/ })).not.toBeInTheDocument();
  });

  it("abre a Gestão de acessos e carrega a lista global através da função protegida", async () => {
    render(<App />);
    await screen.findByRole("heading", { name: "Centro de controlo" });
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: /Gestão de acessos/ }));
    expect(await screen.findByRole("heading", { level: 2, name: "Gestão de acessos" })).toBeInTheDocument();
    expect(await screen.findByText("Não foram encontradas contas.")).toBeInTheDocument();
    expect(mockFunctionInvoke).toHaveBeenCalledWith("manage-platform-access", { body: { action: "list" } });
  });

  it("permite eliminar uma conta Staff na Gestão de acessos preservando a ficha", async () => {
    mockAccessAccounts.splice(0, mockAccessAccounts.length, {
      id: "staff-profile-delete",
      display_name: "Staff a eliminar",
      email: "staff.eliminar@exemplo.pt",
      role: "staff",
      status: "ativo",
      staff_member_id: "staff-member-preserved",
      created_at: "2026-11-26T10:00:00Z",
      last_sign_in_at: "",
    });
    render(<App />);
    await screen.findByRole("heading", { name: "Centro de controlo" });
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: /Gestão de acessos/ }));
    expect(await screen.findByText("Staff a eliminar")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Eliminar conta" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/ficha Staff, as funções e todo o histórico desportivo serão preservados/i)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar eliminação" }));
    await waitFor(() => expect(mockFunctionInvoke).toHaveBeenCalledWith("manage-platform-access", {
      body: { action: "delete_account", targetProfileId: "staff-profile-delete" },
    }));
  });

  it("permite criar um Treinador Principal pela Gestão de acessos", async () => {
    render(<App />);
    await screen.findByRole("heading", { name: "Centro de controlo" });
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: /Gestão de acessos/ }));
    await screen.findByRole("heading", { level: 2, name: "Gestão de acessos" });
    fireEvent.click(screen.getByRole("button", { name: /Criar Treinador Principal/ }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("O que acontece a seguir?")).toBeInTheDocument();
    expect(within(dialog).getByText(/definir a sua palavra-passe/i)).toBeInTheDocument();
    await waitFor(() => expect(within(dialog).getByLabelText(/^Ficha Staff/)).toBeEnabled());
    fireEvent.change(within(dialog).getByLabelText("Nome apresentado *"), { target: { value: "Nova Treinadora Principal" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: /Email de acesso/ }), { target: { value: "nova.treinadora@exemplo.pt" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Criar conta e enviar convite" }));
    await waitFor(() => expect(mockFunctionInvoke).toHaveBeenCalledWith("manage-platform-access", {
      body: { action: "create_trainer_principal", displayName: "Nova Treinadora Principal", email: "nova.treinadora@exemplo.pt", staffMemberId: null },
    }));
    await waitForDialogToClose();
  });

  it("permite associar uma ficha Staff existente ao criar um Treinador Principal", async () => {
    mockAvailableStaff.push({
      id: "staff-record-42",
      name: "Ana Silva",
      full_name: "Ana Silva",
      email: "ana@exemplo.pt",
      roles: ["Treinador Adjunto"],
    });
    render(<App />);
    await screen.findByRole("heading", { name: "Centro de controlo" });
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: /Gestão de acessos/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Criar Treinador Principal/ }));
    const dialog = screen.getByRole("dialog");
    const staffSelect = await within(dialog).findByLabelText(/^Ficha Staff/);
    await waitFor(() => expect(staffSelect).toBeEnabled());
    fireEvent.change(staffSelect, { target: { value: "staff-record-42" } });
    expect(within(dialog).getByLabelText("Nome apresentado *")).toHaveValue("Ana Silva");
    expect(within(dialog).getByRole("textbox", { name: /Email de acesso/ })).toHaveValue("ana@exemplo.pt");
    fireEvent.click(within(dialog).getByRole("button", { name: "Criar conta e enviar convite" }));
    await waitFor(() => expect(mockFunctionInvoke).toHaveBeenCalledWith("manage-platform-access", {
      body: { action: "create_trainer_principal", displayName: "Ana Silva", email: "ana@exemplo.pt", staffMemberId: "staff-record-42" },
    }));
  });

  it("permite reenviar um convite pendente de Treinador Principal", async () => {
    mockAccessAccounts.push({
      id: "trainer-pending-1",
      display_name: "Treinadora Pendente",
      email: "treinadora@exemplo.pt",
      role: "treinador_principal",
      status: "convite_pendente",
      created_at: "2026-11-26T10:00:00Z",
      last_sign_in_at: "",
    });
    render(<App />);
    await screen.findByRole("heading", { name: "Centro de controlo" });
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: /Gestão de acessos/ }));
    expect(await screen.findByText("Treinadora Pendente")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reenviar convite" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/convite anterior será invalidado/i)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar reenvio" }));
    await waitFor(() => expect(mockFunctionInvoke).toHaveBeenCalledWith("manage-platform-access", {
      body: { action: "resend_trainer_invite", targetProfileId: "trainer-pending-1" },
    }));
    await waitForDialogToClose();
  });

  it("permite ao Administrador Principal reenviar um convite pendente de Staff", async () => {
    mockAccessAccounts.push({
      id: "staff-pending-profile",
      display_name: "Elemento Staff Pendente",
      email: "staff.pendente@exemplo.pt",
      role: "staff",
      status: "convite_pendente",
      staff_member_id: "staff-member-pending",
      created_at: "2026-11-26T10:00:00Z",
      last_sign_in_at: "",
    });
    render(<App />);
    await screen.findByRole("heading", { name: "Centro de controlo" });
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: /Gestão de acessos/ }));
    expect(await screen.findByText("Elemento Staff Pendente")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reenviar convite" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/ficha Staff, as funções e o histórico serão preservados/i)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar reenvio" }));
    await waitFor(() => expect(mockFunctionInvoke).toHaveBeenCalledWith("manage-staff-account", {
      body: { action: "resend_invite", staffMemberId: "staff-member-pending" },
    }));
    await waitForDialogToClose();
  });

  it("permite suspender uma conta a partir da Gestão de acessos com confirmação", async () => {
    mockAccessAccounts.push({
      id: "staff-account-2",
      display_name: "Conta de Staff",
      email: "staff@exemplo.pt",
      role: "staff",
      status: "ativo",
      created_at: "2026-11-26T10:00:00Z",
      last_sign_in_at: "2026-11-26T12:00:00Z",
    });
    render(<App />);
    await screen.findByRole("heading", { name: "Centro de controlo" });
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: /Gestão de acessos/ }));
    expect(await screen.findByText("Conta de Staff")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Suspender" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/ficará impedida de iniciar sessão/i)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar suspensão" }));
    await waitFor(() => expect(mockFunctionInvoke).toHaveBeenCalledWith("manage-platform-access", {
      body: { action: "set_status", targetProfileId: "staff-account-2", status: "suspenso" },
    }));
  });

  it("apresenta a opção para terminar uma sessão autenticada", async () => {
    render(<App />);
    expect(await screen.findByRole("button", { name: "Terminar sessão" })).toBeInTheDocument();
  });

  it("abre a área Staff e carrega a lista persistida", async () => {
    mockProfile.role = "treinador_principal";
    render(<App />);
    await screen.findByRole("heading", { name: "Centro de controlo" });
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: /Staff/ }));
    expect(await screen.findByText("Não foram encontrados elementos.")).toBeInTheDocument();
    expect(supabase.from).toHaveBeenCalledWith("staff_members");
  });

  it("guarda um novo elemento e as respetivas funções no Supabase", async () => {
    mockProfile.role = "treinador_principal";
    render(<App />);
    await screen.findByRole("heading", { name: "Centro de controlo" });
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: /Staff/ }));
    await screen.findByText("Não foram encontrados elementos.");
    fireEvent.click(screen.getByRole("button", { name: /Adicionar elemento/ }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByLabelText("Treinador Adjunto")).not.toBeChecked();
    expect(within(dialog).getByLabelText("Treinador Principal")).not.toBeChecked();
    fireEvent.change(within(dialog).getByLabelText("Nome apresentado *"), { target: { value: "Nova treinadora" } });
    fireEvent.change(within(dialog).getByLabelText("Email de convite *"), { target: { value: "nova@exemplo.pt" } });
    fireEvent.click(within(dialog).getByLabelText("Treinador Principal"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Guardar elemento" }));
    await waitForDialogToClose();
    expect(mockStaffInsert).toHaveBeenCalled();
    expect(mockRoleInsert).toHaveBeenCalledWith([
      { staff_member_id: "staff-123", role_name: "Treinador Principal" },
    ]);
  });

  it("envia um convite a um elemento de Staff pendente", async () => {
    mockProfile.role = "treinador_principal";
    mockStaffOrder.mockResolvedValueOnce({
      data: [{
        id: "staff-invite-1",
        name: "Nova treinadora",
        full_name: "Nova treinadora",
        email: "nova@exemplo.pt",
        birth_date: null,
        status: "pendente",
        created_at: "2026-11-26T10:00:00Z",
        staff_member_roles: [{ role_name: "Treinador Principal" }],
      }],
      error: null,
    });
    render(<App />);
    await screen.findByRole("heading", { name: "Centro de controlo" });
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: /Staff/ }));
    expect(await screen.findByText("Nova treinadora")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Enviar convite" }));
    await waitFor(() => expect(mockFunctionInvoke).toHaveBeenCalledWith("invite-staff", {
      body: { staffMemberId: "staff-invite-1" },
    }));
  });


  it("permite reenviar um convite pendente sem criar outra ficha", async () => {
    mockProfile.role = "treinador_principal";
    mockStaffOrder.mockResolvedValueOnce({
      data: [{
        id: "staff-invite-2", profile_id: "pending-profile-2", name: "Treinadora Pendente",
        full_name: "Treinadora Pendente", email: "pendente@exemplo.pt", birth_date: null,
        status: "convite_enviado", created_at: "2026-11-26T10:00:00Z",
        account_deleted_at: null, staff_member_roles: [{ role_name: "Treinador Adjunto" }],
      }],
      error: null,
    });
    render(<App />);
    await screen.findByRole("heading", { name: "Centro de controlo" });
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: /Staff/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Reenviar convite" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/convite anterior será invalidado/i)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar reenvio" }));
    await waitFor(() => expect(mockFunctionInvoke).toHaveBeenCalledWith("manage-staff-account", {
      body: { action: "resend_invite", staffMemberId: "staff-invite-2" },
    }));
  });

  it("permite eliminar a conta de acesso sem eliminar a ficha Staff", async () => {
    mockProfile.role = "treinador_principal";
    mockStaffOrder.mockResolvedValueOnce({
      data: [{
        id: "staff-active-1", profile_id: "active-profile-1", name: "Treinador Ativo",
        full_name: "Treinador Ativo", email: "ativo@exemplo.pt", birth_date: null,
        status: "ativo", created_at: "2026-11-26T10:00:00Z",
        account_deleted_at: null, staff_member_roles: [{ role_name: "Treinador Principal" }],
      }],
      error: null,
    });
    render(<App />);
    await screen.findByRole("heading", { name: "Centro de controlo" });
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: /Staff/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Eliminar conta" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/ficha Staff, as funções e o histórico serão preservados/i)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar eliminação" }));
    await waitFor(() => expect(mockFunctionInvoke).toHaveBeenCalledWith("manage-staff-account", {
      body: { action: "delete_account", staffMemberId: "staff-active-1" },
    }));
  });

  it("permite ao Treinador Principal gerir o Staff", async () => {
    mockProfile.role = "treinador_principal";
    render(<App />);
    await screen.findByRole("heading", { name: "Centro de controlo" });
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: /Staff/ }));
    expect(await screen.findByRole("button", { name: /Adicionar elemento/ })).toBeInTheDocument();
  });

  it("não permite ao Staff gerir elementos do Staff", async () => {
    mockProfile.role = "staff";
    render(<App />);
    await screen.findByRole("heading", { name: "Centro de controlo" });
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: /Staff/ }));
    expect(screen.queryByRole("button", { name: /Adicionar elemento/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Editar" })).not.toBeInTheDocument();
    expect(screen.getByText(/Apenas o Administrador Principal e o Treinador Principal/)).toBeInTheDocument();
  });

  it("impede registar um email que já existe na base de dados", async () => {
    mockProfile.role = "treinador_principal";
    mockStaffOrder.mockResolvedValueOnce({
      data: [{
        id: "existing-1",
        name: "Treinador existente",
        full_name: "Treinador existente",
        email: "treinador@exemplo.pt",
        birth_date: null,
        status: "ativo",
        created_at: "2026-11-25T10:00:00Z",
        staff_member_roles: [{ role_name: "Treinador Principal" }],
      }],
      error: null,
    });
    render(<App />);
    await screen.findByRole("heading", { name: "Centro de controlo" });
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: /Staff/ }));
    expect(await screen.findByText("Treinador existente")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Adicionar elemento/ }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Nome apresentado *"), { target: { value: "Duplicado" } });
    fireEvent.change(within(dialog).getByLabelText("Email de convite *"), { target: { value: "treinador@exemplo.pt" } });
    fireEvent.click(within(dialog).getByLabelText("Treinador Principal"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Guardar elemento" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Já existe um registo de Staff com este email.");
  });
});

async function waitForDialogToClose() {
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
}

describe("definição de palavra-passe", () => {
  it("ativa um convite Staff através de código OTP sem abrir um link de autenticação", async () => {
    mockUserMetadata.invite_kind = "staff";
    mockProfile.role = "treinador_principal";
    mockProfile.status = "convite_pendente";
    vi.mocked(supabase.auth.getSession).mockResolvedValueOnce({ data: { session: null }, error: null } as never);
    vi.mocked(supabase.auth.verifyOtp).mockResolvedValueOnce({
      data: { session: { user: { id: "test-user", user_metadata: mockUserMetadata } } },
      error: null,
    } as never);
    render(<App />);
    await screen.findByRole("heading", { name: "Iniciar sessão" });
    fireEvent.click(screen.getByRole("button", { name: /Recebi um convite/ }));
    fireEvent.change(screen.getByLabelText("Email do convite"), { target: { value: "treinadora@exemplo.pt" } });
    fireEvent.change(screen.getByLabelText("Código de ativação"), { target: { value: "12345678" } });
    fireEvent.click(screen.getByRole("button", { name: "Validar código e continuar" }));
    await waitFor(() => expect(supabase.auth.verifyOtp).toHaveBeenCalledWith({
      email: "treinadora@exemplo.pt",
      token: "12345678",
      type: "invite",
    }));
    expect(await screen.findByRole("heading", { name: "Definir palavra-passe" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Nova palavra-passe"), { target: { value: "FutsalSeguro2026!" } });
    fireEvent.change(screen.getByLabelText("Confirmar palavra-passe"), { target: { value: "FutsalSeguro2026!" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar palavra-passe" }));
    await waitFor(() => expect(mockFunctionInvoke).toHaveBeenCalledWith("accept-staff-invite", { body: {} }));
  });

  it("ativa um convite já confirmado através do OTP de ativação do template Magic Link", async () => {
    mockUserMetadata.invite_kind = "staff";
    mockProfile.role = "treinador_principal";
    mockProfile.status = "convite_pendente";
    vi.mocked(supabase.auth.getSession).mockResolvedValueOnce({ data: { session: null }, error: null } as never);
    vi.mocked(supabase.auth.verifyOtp)
      .mockResolvedValueOnce({ data: { session: null }, error: { message: "Token inválido" } } as never)
      .mockResolvedValueOnce({
        data: { session: { user: { id: "test-user", user_metadata: mockUserMetadata } } },
        error: null,
      } as never);
    render(<App />);
    await screen.findByRole("heading", { name: "Iniciar sessão" });
    fireEvent.click(screen.getByRole("button", { name: /Recebi um convite/ }));
    fireEvent.change(screen.getByLabelText("Email do convite"), { target: { value: "treinadora@exemplo.pt" } });
    fireEvent.change(screen.getByLabelText("Código de ativação"), { target: { value: "12345678" } });
    fireEvent.click(screen.getByRole("button", { name: "Validar código e continuar" }));
    await waitFor(() => expect(supabase.auth.verifyOtp).toHaveBeenNthCalledWith(2, {
      email: "treinadora@exemplo.pt",
      token: "12345678",
      type: "email",
    }));
    expect(await screen.findByRole("heading", { name: "Definir palavra-passe" })).toBeInTheDocument();
  });

  it("recupera a palavra-passe com código OTP de oito algarismos e ativa o perfil Staff pendente", async () => {
    mockUserMetadata.invite_kind = "staff";
    mockProfile.role = "treinador_principal";
    mockProfile.status = "convite_pendente";
    vi.mocked(supabase.auth.getSession).mockResolvedValueOnce({ data: { session: null }, error: null } as never);
    render(<App />);
    await screen.findByRole("heading", { name: "Iniciar sessão" });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "treinadora@exemplo.pt" } });
    fireEvent.click(screen.getByRole("button", { name: "Esqueceste-te?" }));
    await waitFor(() => expect(supabase.auth.resetPasswordForEmail).toHaveBeenCalledWith("treinadora@exemplo.pt"));
    expect(await screen.findByRole("heading", { name: "Recuperar palavra-passe por código" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Código de recuperação"), { target: { value: "87654321" } });
    fireEvent.click(screen.getByRole("button", { name: "Validar código e continuar" }));
    await waitFor(() => expect(supabase.auth.verifyOtp).toHaveBeenCalledWith({
      email: "treinadora@exemplo.pt",
      token: "87654321",
      type: "recovery",
    }));
    expect(await screen.findByRole("heading", { name: "Definir palavra-passe" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Nova palavra-passe"), { target: { value: "FutsalSeguro2026!" } });
    fireEvent.change(screen.getByLabelText("Confirmar palavra-passe"), { target: { value: "FutsalSeguro2026!" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar palavra-passe" }));
    await waitFor(() => expect(mockFunctionInvoke).toHaveBeenCalledWith("accept-staff-invite", { body: {} }));
  });

  it("ignora um marcador de recuperação antigo sem token e mantém o login normal", async () => {
    window.history.replaceState(null, document.title, "/#type=recovery");
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Centro de controlo" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Definir palavra-passe" })).not.toBeInTheDocument();
    expect(window.location.hash).toBe("");
  });

  it("apresenta o formulário quando a pessoa abre um convite", async () => {
    window.history.replaceState(null, document.title, "/#access_token=test&type=invite");
    render(<App />);
    expect(await screen.findByRole("heading", { name: "Definir palavra-passe" })).toBeInTheDocument();
    expect(screen.getByLabelText("Nova palavra-passe")).toBeInTheDocument();
    expect(screen.getByLabelText("Confirmar palavra-passe")).toBeInTheDocument();
  });

  it("conclui o convite do primeiro Administrador sem chamar a ativação Staff", async () => {
    mockUserMetadata.invite_kind = "initial_admin";
    window.history.replaceState(null, document.title, "/#access_token=test&type=invite");
    render(<App />);
    await screen.findByRole("heading", { name: "Definir palavra-passe" });
    fireEvent.change(screen.getByLabelText("Nova palavra-passe"), { target: { value: "FutsalSeguro2026!" } });
    fireEvent.change(screen.getByLabelText("Confirmar palavra-passe"), { target: { value: "FutsalSeguro2026!" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar palavra-passe" }));
    await waitFor(() => expect(supabase.auth.updateUser).toHaveBeenCalledWith({ password: "FutsalSeguro2026!" }));
    expect(mockFunctionInvoke).not.toHaveBeenCalledWith("accept-staff-invite", { body: {} });
    expect(await screen.findByRole("heading", { name: "Centro de controlo" })).toBeInTheDocument();
  });

  it("ativa o perfil de Treinador Principal depois de definir a palavra-passe do convite", async () => {
    mockUserMetadata.invite_kind = "staff";
    mockProfile.role = "treinador_principal";
    mockProfile.status = "convite_pendente";
    window.history.replaceState(null, document.title, "/#access_token=test&type=invite");
    render(<App />);
    await screen.findByRole("heading", { name: "Definir palavra-passe" });
    fireEvent.change(screen.getByLabelText("Nova palavra-passe"), { target: { value: "FutsalSeguro2026!" } });
    fireEvent.change(screen.getByLabelText("Confirmar palavra-passe"), { target: { value: "FutsalSeguro2026!" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar palavra-passe" }));
    await waitFor(() => expect(mockFunctionInvoke).toHaveBeenCalledWith("accept-staff-invite", { body: {} }));
    expect(await screen.findByRole("heading", { name: "Centro de controlo" })).toBeInTheDocument();
  });

  it("ativa o perfil Staff depois de definir a palavra-passe do convite", async () => {
    mockUserMetadata.invite_kind = "staff";
    mockProfile.role = "staff";
    mockProfile.status = "convite_pendente";
    window.history.replaceState(null, document.title, "/#access_token=test&type=invite");
    render(<App />);
    await screen.findByRole("heading", { name: "Definir palavra-passe" });
    fireEvent.change(screen.getByLabelText("Nova palavra-passe"), { target: { value: "FutsalSeguro2026!" } });
    fireEvent.change(screen.getByLabelText("Confirmar palavra-passe"), { target: { value: "FutsalSeguro2026!" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar palavra-passe" }));
    await waitFor(() => expect(mockFunctionInvoke).toHaveBeenCalledWith("accept-staff-invite", { body: {} }));
    expect(await screen.findByRole("heading", { name: "Centro de controlo" })).toBeInTheDocument();
  });

  it("rejeita uma palavra-passe que não cumpre os requisitos", async () => {
    window.history.replaceState(null, document.title, "/#access_token=test&type=invite");
    render(<App />);
    await screen.findByRole("heading", { name: "Definir palavra-passe" });
    fireEvent.change(screen.getByLabelText("Nova palavra-passe"), { target: { value: "palavrapasse" } });
    fireEvent.change(screen.getByLabelText("Confirmar palavra-passe"), { target: { value: "palavrapasse" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar palavra-passe" }));
    expect(screen.getByRole("alert")).toHaveTextContent("A palavra-passe deve ter pelo menos 12 caracteres");
    expect(supabase.auth.updateUser).not.toHaveBeenCalled();
  });

  it("ativa o perfil de jogadora pendente depois de definir a palavra-passe por OTP", async () => {
    mockUserMetadata.invite_kind = "player";
    mockProfile.role = "jogadora";
    mockProfile.status = "convite_pendente";
    window.history.replaceState(null, document.title, "/#access_token=test&type=recovery");
    render(<App />);
    await screen.findByRole("heading", { name: "Definir palavra-passe" });
    fireEvent.change(screen.getByLabelText("Nova palavra-passe"), { target: { value: "FutsalSeguro2026!" } });
    fireEvent.change(screen.getByLabelText("Confirmar palavra-passe"), { target: { value: "FutsalSeguro2026!" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar palavra-passe" }));
    await waitFor(() => expect(supabase.auth.updateUser).toHaveBeenCalledWith({ password: "FutsalSeguro2026!" }));
    await waitFor(() => expect(mockFunctionInvoke).toHaveBeenCalledWith("accept-staff-invite", { body: {} }));
    expect(await screen.findByRole("heading", { name: "Centro de controlo" })).toBeInTheDocument();
  });

  it("conclui a ativação de Staff pendente após recuperar a palavra-passe", async () => {
    mockUserMetadata.invite_kind = "staff";
    mockProfile.role = "treinador_principal";
    mockProfile.status = "convite_pendente";
    window.history.replaceState(null, document.title, "/#access_token=test&type=recovery");
    render(<App />);
    await screen.findByRole("heading", { name: "Definir palavra-passe" });
    fireEvent.change(screen.getByLabelText("Nova palavra-passe"), { target: { value: "FutsalSeguro2026!" } });
    fireEvent.change(screen.getByLabelText("Confirmar palavra-passe"), { target: { value: "FutsalSeguro2026!" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar palavra-passe" }));
    await waitFor(() => expect(supabase.auth.updateUser).toHaveBeenCalledWith({ password: "FutsalSeguro2026!" }));
    await waitFor(() => expect(mockFunctionInvoke).toHaveBeenCalledWith("accept-staff-invite", { body: {} }));
    expect(await screen.findByRole("heading", { name: "Centro de controlo" })).toBeInTheDocument();
  });
});
