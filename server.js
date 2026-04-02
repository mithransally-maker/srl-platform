const express = require('express');
const cors = require('cors');
const app = express();

app.use(cors());
app.use(express.json());

// DeepSeek API 配置 - 使用您的新API Key
const DEEPSEEK_API_KEY = 'sk-d4a3188eb7004161aca9343fb918cbaf';

// 数据存储
let participants = [];
let logs = [];
let teacherQuestions = [];

// ==================== AI 接口 ====================
app.post('/api/ai/ask', async (req, res) => {
  const { question, stage, essayLength, outlineLength } = req.body;
  
  console.log('收到AI请求:', question.substring(0, 50));
  
  const systemPrompt = `你是学习支持助手，帮助学习者完成关于"人机双师协同如何影响学习过程与学习成效"的学术短文。

核心知识：
- 元认知懒惰：过度依赖AI导致减少自我监控和深度思考
- SRL三阶段：前思(目标计划)→表现(执行监控)→反思(评价调整)
- 研究发现：AI组写作分数提升最大，但知识迁移无差异；教师组有更多评估-定向循环

回答要求：
1. 简洁实用，150字以内
2. 结合研究发现
3. 鼓励但不代写
4. 用中文回答`;

  const userMessage = `当前阶段：${stage === 'task' ? '正式写作' : '修订阶段'}
当前文章长度：${essayLength}字
当前提纲长度：${outlineLength}字

学生问题：${question}

请根据学生的问题和当前写作情况，提供有针对性的帮助。`;

  try {
    console.log('正在调用 DeepSeek API...');
    
    const response = await fetch('https://api.deepseek.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${DEEPSEEK_API_KEY}`
      },
      body: JSON.stringify({
        model: 'deepseek-chat',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userMessage }
        ],
        temperature: 0.7,
        max_tokens: 500
      })
    });

    console.log('API响应状态:', response.status);

    if (!response.ok) {
      const errorText = await response.text();
      console.error('API错误详情:', errorText);
      
      if (response.status === 401) {
        return res.json({ ok: false, reply: '❌ API Key无效，请检查DeepSeek API Key是否正确' });
      } else if (response.status === 402) {
        return res.json({ ok: false, reply: '❌ 账户余额不足，请去DeepSeek平台充值' });
      } else if (response.status === 429) {
        return res.json({ ok: false, reply: '⏰ 调用频率过高，请稍后再试' });
      } else {
        return res.json({ ok: false, reply: `❌ API错误(${response.status})，请稍后重试` });
      }
    }

    const data = await response.json();
    console.log('AI回复成功');
    
    const reply = data.choices[0].message.content;
    res.json({ ok: true, reply });
    
  } catch (error) {
    console.error('网络错误:', error.message);
    res.json({ ok: false, reply: '🌐 网络连接失败，请检查电脑是否能访问外网' });
  }
});

// ==================== 保存被试数据 ====================
app.post('/api/participant/save', (req, res) => {
  const { participantId, group, data } = req.body;
  const index = participants.findIndex(p => p.participantId === participantId);
  if (index !== -1) {
    participants[index] = { ...participants[index], ...data, updatedAt: new Date().toISOString() };
  } else {
    participants.push({ participantId, group, ...data, createdAt: new Date().toISOString() });
  }
  res.json({ ok: true });
});

// ==================== 获取所有被试 ====================
app.get('/api/participants', (req, res) => {
  res.json(participants);
});

// ==================== 获取单个被试 ====================
app.get('/api/participant/:participantId', (req, res) => {
  const p = participants.find(p => p.participantId === req.params.participantId);
  res.json(p || null);
});

// ==================== 保存日志 ====================
app.post('/api/log', (req, res) => {
  logs.push(req.body);
  res.json({ ok: true });
});

// ==================== 获取所有日志 ====================
app.get('/api/all-logs', (req, res) => {
  res.json(logs);
});

// ==================== 获取某个被试的日志 ====================
app.get('/api/logs/:participantId', (req, res) => {
  const participantLogs = logs.filter(l => l.participant_id === req.params.participantId);
  res.json(participantLogs);
});

// ==================== 学生提问 ====================
app.post('/api/teacher/question', (req, res) => {
  const { participantId, group, stage, question, outline, essay } = req.body;
  const item = {
    id: Date.now().toString(),
    participantId,
    group,
    stage,
    question,
    outline,
    essay,
    reply: '',
    status: 'pending',
    createdAt: new Date().toISOString()
  };
  teacherQuestions.unshift(item);
  console.log(`收到提问 from ${participantId}: ${question.substring(0, 50)}`);
  res.json({ ok: true, item });
});

// ==================== 获取所有问题 ====================
app.get('/api/teacher/questions', (req, res) => {
  res.json(teacherQuestions);
});

// ==================== 教师回复 ====================
app.post('/api/teacher/reply', (req, res) => {
  const { id, reply } = req.body;
  const index = teacherQuestions.findIndex(q => q.id === id);
  if (index !== -1) {
    teacherQuestions[index] = { ...teacherQuestions[index], reply, status: 'answered', updatedAt: new Date().toISOString() };
    console.log(`回复问题 ${id}`);
    res.json({ ok: true });
  } else {
    res.json({ ok: false });
  }
});

// ==================== 获取某个学生的回复 ====================
app.get('/api/teacher/replies/:participantId', (req, res) => {
  const replies = teacherQuestions.filter(q => q.participantId === req.params.participantId && q.status === 'answered');
  res.json(replies);
});

// ==================== 统计数据 ====================
app.get('/api/stats', (req, res) => {
  const groupStats = {
    control: participants.filter(p => p.group === 'control').length,
    ai: participants.filter(p => p.group === 'ai').length,
    teacher: participants.filter(p => p.group === 'teacher').length,
    hybrid: participants.filter(p => p.group === 'hybrid').length
  };
  const stageStats = {
    pretest: participants.filter(p => p.stage === 'pretest').length,
    materials: participants.filter(p => p.stage === 'materials').length,
    instruction: participants.filter(p => p.stage === 'instruction').length,
    task: participants.filter(p => p.stage === 'task').length,
    revise: participants.filter(p => p.stage === 'revise').length,
    posttest: participants.filter(p => p.stage === 'posttest').length
  };
  res.json({ 
    participants: participants.length, 
    logs: logs.length, 
    questions: teacherQuestions.length, 
    groupStats, 
    stageStats 
  });
});

const PORT = 3001;
app.listen(PORT, () => {
  console.log(`========================================`);
  console.log(`🚀 后端服务已启动！`);
  console.log(`📡 地址: http://localhost:${PORT}`);
  console.log(`🤖 DeepSeek AI 已配置（使用新API Key）`);
  console.log(`========================================`);
});