import { GoogleGenAI } from '@google/genai';
import type { CareerInventory, NavSection } from '../src/types/career.ts';

export interface ChatTurn {
  role: 'user' | 'model';
  text: string;
}

const MODEL_NAME = 'gemini-4-hydrogen';

const SECTION_LABELS: Record<NavSection, string> = {
  resume: '履歴書（基本情報・学歴・職歴・自己PR）',
  work: '職務経歴書（職務要約・参画プロジェクト）',
  certifications: '保有資格',
  skills: '保有スキル',
  data: 'データ管理・SQLite',
};

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY が設定されていません。AI Studio の Settings > Secrets（またはローカルの .env）に API キーを設定してください。',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function buildSanitizedCareerContext(inventory: CareerInventory, activeSection: NavSection): string {
  // Exclude raw photo base64 and sensitive personal contact details (address, phone, email, birthDate)
  const sections: string[] = [
    `現在表示中の画面: ${SECTION_LABELS[activeSection] ?? activeSection}`,
  ];

  const p = inventory.resumeProfile;
  if (p.selfPr || p.careerVision) {
    sections.push('【履歴書・自己PR / キャリア志向】');
    if (p.selfPr) sections.push(`自己PR:\n${p.selfPr}`);
    if (p.careerVision) sections.push(`志望動機・キャリア志向:\n${p.careerVision}`);
  }

  if (inventory.resumeEntries.length > 0) {
    sections.push('【学歴・職歴】');
    for (const e of inventory.resumeEntries.slice(0, 30)) {
      sections.push(`- [${e.entryType === 'education' ? '学歴' : '職歴'}] ${e.yearMonth} ${e.description}`);
    }
  }

  const ws = inventory.workSummary;
  if (ws.summaryText || ws.coreStrengths || ws.preferredRoles) {
    sections.push('【職務経歴書・要約】');
    if (ws.summaryText) sections.push(`職務要約:\n${ws.summaryText}`);
    if (ws.coreStrengths) sections.push(`活かせる強み:\n${ws.coreStrengths}`);
    if (ws.preferredRoles) sections.push(`希望ポジション: ${ws.preferredRoles}`);
  }

  if (inventory.workProjects.length > 0) {
    sections.push('【参画プロジェクト】');
    for (const proj of inventory.workProjects.slice(0, 20)) {
      const period = `${proj.startYm || '未設定'}〜${proj.isOngoing ? '現在' : proj.endYm || '未設定'}`;
      sections.push(
        `- ${proj.projectName}（${proj.companyName || '企業名未設定'} / ${period} / 役割: ${proj.role || '未設定'} / 規模: ${proj.teamSize || '未設定'}）\n` +
          `  工程: ${proj.phases.join('・') || 'なし'} / 技術: ${proj.techStack.join(', ') || 'なし'}\n` +
          `  概要: ${proj.overview || 'なし'}\n` +
          `  成果: ${proj.achievements || 'なし'}`,
      );
    }
  }

  if (inventory.certifications.length > 0) {
    sections.push('【保有資格】');
    for (const c of inventory.certifications.slice(0, 30)) {
      sections.push(
        `- ${c.name}（${c.issuer || '発行機関未設定'} / 取得: ${c.acquiredYm || '未設定'}${c.expiresYm ? ` / 期限: ${c.expiresYm}` : ''}）`,
      );
    }
  }

  if (inventory.skills.length > 0) {
    sections.push('【保有スキル】');
    for (const s of inventory.skills.slice(0, 50)) {
      sections.push(
        `- ${s.name}（${s.years.toFixed(1)}年 / Lv.${s.level} / 最終利用: ${s.lastUsedYear || '未設定'}）${s.notes ? `: ${s.notes}` : ''}`,
      );
    }
  }

  return sections.join('\n');
}

export function sanitizeChatTurns(raw: unknown): ChatTurn[] {
  if (!Array.isArray(raw)) {
    throw new Error('チャットメッセージの形式が正しくありません。');
  }
  const turns: ChatTurn[] = [];
  for (const item of raw.slice(-20)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const role = obj.role === 'model' ? 'model' : obj.role === 'user' ? 'user' : null;
    const text = typeof obj.text === 'string' ? obj.text.trim().slice(0, 4000) : '';
    if (role && text) {
      turns.push({ role, text });
    }
  }
  if (turns.length === 0 || turns[turns.length - 1].role !== 'user') {
    throw new Error('相談内容を入力してください。');
  }
  return turns;
}

export async function* streamCareerChat(params: {
  messages: ChatTurn[];
  includeContext: boolean;
  activeSection: NavSection;
  inventory: CareerInventory;
}): AsyncGenerator<string> {
  const ai = createGeminiClient();

  const contextBlock = params.includeContext
    ? `\n\n以下はユーザーの現在のキャリア棚卸しデータです。回答時に必要に応じて具体的に参照してください。\n---\n${buildSanitizedCareerContext(params.inventory, params.activeSection)}\n---`
    : '';

  const systemInstruction =
    'あなたはIT系ソフトウェア開発エンジニア専任のキャリア棚卸しアドバイザーです。' +
    '履歴書・職務経歴書・保有資格・保有スキルの整理、定量的な成果（STAR法）の言語化、技術選定や今後のキャリアパスの相談に対して、実務目線で具体的かつ簡潔に日本語でアドバイスしてください。' +
    '見出しや箇条書きを活用し、ユーザーがそのまま履歴書や職務経歴書に転記・応用しやすい表現を心がけてください。長くなりすぎないよう要点を整理して回答してください。' +
    contextBlock;

  const contents = params.messages.map((turn) => ({
    role: turn.role,
    parts: [{ text: turn.text }],
  }));

  const maxAttempts = 3;
  let lastError: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const stream = await ai.models.generateContentStream({
        model: MODEL_NAME,
        contents,
        config: {
          systemInstruction,
        },
      });

      for await (const chunk of stream) {
        if (chunk.text) {
          yield chunk.text;
        }
      }
      return;
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient = /503|UNAVAILABLE|overloaded|high demand|ECONNRESET|ETIMEDOUT/i.test(msg);
      if (isTransient && attempt < maxAttempts) {
        const delayMs = 600 * Math.pow(2, attempt - 1);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      throw err;
    }
  }

  throw lastError ?? new Error('AIの応答取得に失敗しました。');
}
