import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const { mockProfile, mockStaffOrder, mockStaffInsert, mockRoleInsert, mockStaffUpdate, mockFunctionInvoke, mockAccessAccounts, mockUserMetadata, mockTrainerProfile } = vi.hoisted(() => ({
  mockProfile: { role: "administrador_principal", status: "ativo" },
  mockUserMetadata: {} as Record<string, string>,
  mockTrainerProfile: { id: "trainer-staff-1", name: "Ana", full_name: "Ana Maria Silva", birth_date: "1985-04-12", photo_path: null, staff_member_roles: [{ role_name: "Treinador Principal" }] },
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
          select: vi.fn(() => ({
            order: mockStaffOrder,
            eq: vi.fn(() => ({ maybeSingle: vi.fn().mockResolvedValue({ data: mockTrainerProfile, error: null }) })),
          })),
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
    storage: { from: vi.fn(() => ({
      createSignedUrl: vi.fn().mockResolvedValue({ data: { signedUrl: "https://example.test/profile.jpg" }, error: null }),
      upload: vi.fn().mockResolvedValue({ error: null }),
      remove: vi.fn().mockResolvedValue({ error: null }),
    })) },
  },
  testSupabaseConnection: vi.fn().mockResolvedValue(true),
}));

import App from "./App";
import { supabase } from "./lib/supabase";

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, document.title, window.location.pathname + window.location.search);
  vi.clearAllMocks();
  mockProfile.role = "administrador_principal";
  mockProfile.status = "ativo";
  mockAccessAccounts.length = 0;
  for (const key of Object.keys(mockUserMetadata)) delete mockUserMetadata[key];
  mockStaffOrder.mockResolvedValue({ data: [], error: null });
  mockStaffInsert.mockResolvedValue({ data: { id: "staff-123" }, error: null });
  mockRoleInsert.mockResolvedValue({ error: null });
  mockStaffUpdate.mockResolvedValue({ error: null });
  Object.assign(mockTrainerProfile, { id: "trainer-staff-1", name: "Ana", full_name: "Ana Maria Silva", birth_date: "1985-04-12", photo_path: null, staff_member_roles: [{ role_name: "Treinador Principal" }] });
  mockFunctionInvoke.mockImplementation(async (name: string, options?: { body?: { action?: string; status?: string } }) => {
    if (name === "accept-staff-invite") mockProfile.status = "ativo";
    if (name === "manage-platform-access" && options?.body?.action === "list") {
      return { data: { accounts: mockAccessAccounts }, error: null };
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
    for (const item of ["O meu perfil", "Staff", "Plantel", "Competições", "Jogos", "Análise", "Treinos", "Biblioteca de vídeos"]) {
      expect(navigation.queryByRole("button", { name: new RegExp(item) })).not.toBeInTheDocument();
    }
    expect(screen.queryByRole("heading", { name: "Áreas do projeto" })).not.toBeInTheDocument();
  });


  it("mostra os módulos desportivos ao Treinador Principal, sem ferramentas exclusivas de administração", async () => {
    mockProfile.role = "treinador_principal";
    render(<App />);
    await screen.findByRole("heading", { name: "Centro de controlo" });
    const navigation = within(screen.getByRole("navigation"));
    for (const item of ["O meu perfil", "Staff", "Plantel", "Competições", "Jogos", "Análise", "Treinos", "Biblioteca de vídeos"]) {
      expect(navigation.getByRole("button", { name: new RegExp(item) })).toBeInTheDocument();
    }
    expect(navigation.queryByRole("button", { name: /Gestão de acessos/ })).not.toBeInTheDocument();
  });

  it("mostra ao Staff os módulos desportivos sem ferramentas administrativas", async () => {
    mockProfile.role = "staff";
    render(<App />);
    await screen.findByRole("heading", { name: "Centro de controlo" });
    const navigation = within(screen.getByRole("navigation"));
    for (const item of ["Staff", "Plantel", "Competições", "Jogos", "Análise", "Treinos", "Biblioteca de vídeos"]) {
      expect(navigation.getByRole("button", { name: new RegExp(item) })).toBeInTheDocument();
    }
    expect(navigation.queryByRole("button", { name: /Perfil da jogadora/ })).not.toBeInTheDocument();
    expect(navigation.queryByRole("button", { name: /Gestão de acessos/ })).not.toBeInTheDocument();
  });

  it("permite ao Treinador Principal consultar e editar apenas os dados pessoais do próprio perfil", async () => {
    mockProfile.role = "treinador_principal";
    render(<App />);
    await screen.findByRole("heading", { name: "Centro de controlo" });
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: /O meu perfil/ }));
    expect(await screen.findByRole("heading", { level: 2, name: "O meu perfil" })).toBeInTheDocument();
    expect(screen.getByDisplayValue("Ana")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Ana Maria Silva")).toBeInTheDocument();
    expect(screen.getAllByText("Treinador Principal").length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Ana M." } });
    fireEvent.change(screen.getByLabelText("Nome completo"), { target: { value: "Ana Maria Silva Costa" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar alterações" }));
    await waitFor(() => expect(supabase.rpc).toHaveBeenCalledWith("update_own_trainer_profile", {
      p_name: "Ana M.",
      p_full_name: "Ana Maria Silva Costa",
      p_birth_date: "1985-04-12",
      p_photo_path: null,
    }));
    expect(screen.getByText("Ana M.")).toBeInTheDocument();
  });

  it("mantém o painel inicial partilhado e coloca as estatísticas aprofundadas em Análise", async () => {
    mockProfile.role = "treinador_principal";
    render(<App />);
    expect(await screen.findByRole("heading", { level: 2, name: "O trabalho da equipa, num só lugar." })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "Próximo jogo" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "Último resultado" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "Convocatória do próximo jogo" })).toBeInTheDocument();
    expect(screen.queryByText("Indicadores coletivos")).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: /Análise/ }));
    expect(await screen.findByRole("heading", { level: 2, name: "Análise desportiva" })).toBeInTheDocument();
    expect(screen.getByText("Época competitiva")).toBeInTheDocument();
    expect(screen.getByText("Indicadores coletivos")).toBeInTheDocument();
    expect(screen.getByText("Produção das atletas")).toBeInTheDocument();
    expect(screen.queryByText("Presenças nos treinos")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Treinos" }));
    expect(screen.getByRole("heading", { level: 3, name: "Assiduidade e esforço da equipa" })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: /Staff/ }));
    expect(await screen.findByText("Não foram encontrados elementos.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Adicionar elemento/ })).toBeInTheDocument();
  });

  it("apresenta o mesmo painel inicial ao Staff e mantém a Análise disponível sem permissões de gestão", async () => {
    mockProfile.role = "staff";
    render(<App />);
    expect(await screen.findByRole("heading", { level: 2, name: "O trabalho da equipa, num só lugar." })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "Próximo jogo" })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name: /Análise/ }));
    expect(await screen.findByRole("heading", { level: 2, name: "Análise desportiva" })).toBeInTheDocument();
    expect(screen.getByText("Produção das atletas")).toBeInTheDocument();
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
    expect(within(dialog).getByText(/ficha Staff, as funções e o histórico desportivo serão preservados/i)).toBeInTheDocument();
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
    expect(within(dialog).queryByLabelText(/Ficha Staff/)).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText(/Nome.*identificativo apresentado/), { target: { value: "Ana" } });
    fireEvent.change(within(dialog).getByLabelText(/Nome completo/), { target: { value: "Ana Maria Silva" } });
    fireEvent.change(within(dialog).getByLabelText(/Data de nascimento/), { target: { value: "1985-04-12" } });
    fireEvent.change(within(dialog).getByRole("textbox", { name: /Email de acesso/ }), { target: { value: "nova.treinadora@exemplo.pt" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Criar conta" }));
    await waitFor(() => expect(mockFunctionInvoke).toHaveBeenCalledWith("manage-platform-access", {
      body: { action: "create_trainer_principal", name: "Ana", fullName: "Ana Maria Silva", birthDate: "1985-04-12", email: "nova.treinadora@exemplo.pt" },
    }));
    await waitForDialogToClose();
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
    expect(within(dialog).queryByLabelText("Treinador Principal")).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText("Nome apresentado *"), { target: { value: "Nova treinadora" } });
    fireEvent.change(within(dialog).getByLabelText("Email de acesso *"), { target: { value: "nova@exemplo.pt" } });
    fireEvent.click(within(dialog).getByLabelText("Treinador Adjunto"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Guardar elemento" }));
    await waitForDialogToClose();
    expect(mockStaffInsert).toHaveBeenCalled();
    expect(mockRoleInsert).toHaveBeenCalledWith([
      { staff_member_id: "staff-123", role_name: "Treinador Adjunto" },
    ]);
  });

  it("cria uma conta para um elemento Staff pendente", async () => {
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
    fireEvent.click(screen.getByRole("button", { name: "Criar conta" }));
    await waitFor(() => expect(mockFunctionInvoke).toHaveBeenCalledWith("create-staff-account", {
      body: { staffMemberId: "staff-invite-1" },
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
    expect(screen.getByText(/O estado da conta é apenas informativo/)).toBeInTheDocument();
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
    fireEvent.change(within(dialog).getByLabelText("Email de acesso *"), { target: { value: "treinador@exemplo.pt" } });
    fireEvent.click(within(dialog).getByLabelText("Treinador Adjunto"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Guardar elemento" }));
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Já existe um registo de Staff com este email.");
  });
});

async function waitForDialogToClose() {
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
}

describe("definição de palavra-passe", () => {
  it("permite definir a palavra-passe no primeiro acesso sem email de ativação", async () => {
    vi.mocked(supabase.auth.getSession).mockResolvedValueOnce({ data: { session: null }, error: null } as never);
    render(<App />);
    await screen.findByRole("heading", { name: "Iniciar sessão" });
    fireEvent.click(screen.getByRole("button", { name: /Primeiro acesso/ }));
    fireEvent.change(screen.getByLabelText("Email da conta"), { target: { value: "nova@exemplo.pt" } });
    fireEvent.change(screen.getByLabelText("Nova palavra-passe"), { target: { value: "FutsalSeguro2026!" } });
    fireEvent.change(screen.getByLabelText("Confirmar palavra-passe"), { target: { value: "FutsalSeguro2026!" } });
    fireEvent.click(screen.getByRole("button", { name: "Definir palavra-passe e ativar" }));
    await waitFor(() => expect(mockFunctionInvoke).toHaveBeenCalledWith("complete-first-access", {
      body: { email: "nova@exemplo.pt", password: "FutsalSeguro2026!", confirmPassword: "FutsalSeguro2026!" },
    }));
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
    expect(await screen.findByRole("heading", { name: "O meu perfil", level: 1 })).toBeInTheDocument();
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
