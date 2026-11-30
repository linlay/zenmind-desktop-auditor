export const executeExamples = {
  ticket: {
    label: '客服工单分流',
    message: '根据 ticket 判断工单类别和紧急程度。无法开具发票归为 billing，未影响业务的发票问题为 low。只有工单正文明确写出“需要人工介入”时，才将 needsHuman 设为 true，其余情况为 false。用 result_submit 提交结果。',
    input: { ticket: '订单 ZM-2048 已付款，但开票页面显示“无法开具发票”。客户下周三前需要报销，其他功能正常。' },
    schema: {
      type: 'object',
      properties: {
        category: { enum: ['billing', 'technical', 'account', 'other'] },
        priority: { enum: ['low', 'normal', 'high'] },
        needsHuman: { type: 'boolean' }
      },
      required: ['category', 'priority', 'needsHuman'],
      additionalProperties: false
    }
  },
  meeting: {
    label: '会议行动项提取',
    message: '从 notes 提取已明确的行动项，每项记录负责人、事项和 YYYY-MM-DD 格式的截止日期。跳过未安排工作的讨论。用 result_submit 提交结果。',
    input: { notes: '产品周会（2026-11-26）。陈清承诺在 2026-11-30 前整理回访名单。李明负责在 2026-12-02 前补齐发布说明。会上也讨论了下一版配色，未安排后续动作。' },
    schema: {
      type: 'object',
      properties: {
        actions: {
          type: 'array',
          items: {
            type: 'object',
            properties: { owner: { type: 'string' }, task: { type: 'string' }, dueDate: { type: 'string' } },
            required: ['owner', 'task', 'dueDate'],
            additionalProperties: false
          }
        }
      },
      required: ['actions'],
      additionalProperties: false
    }
  },
  order: {
    label: '订单金额核算',
    message: 'units 乘以 unitPriceCents 得到每种商品的小计。把折扣从所有小计的合计中扣除，所有金额用整数分。用 result_submit 提交结果。',
    input: {
      orderId: 'ZM-1042',
      items: [{ sku: 'NOTE-A5', units: 2, unitPriceCents: 3500 }, { sku: 'PEN-BLK', units: 3, unitPriceCents: 1200 }],
      discountCents: 1000
    },
    schema: {
      type: 'object',
      properties: {
        orderId: { type: 'string' },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: { sku: { type: 'string' }, subtotalCents: { type: 'integer', minimum: 0 } },
            required: ['sku', 'subtotalCents'],
            additionalProperties: false
          }
        },
        totalCents: { type: 'integer', minimum: 0 }
      },
      required: ['orderId', 'items', 'totalCents'],
      additionalProperties: false
    }
  },
  summary: {
    label: '通知摘要与标签',
    message: '把 notice 概括成一句简明的中文摘要，保留日期、时间和受影响的功能。选取一到三个简短标签，并用 result_submit 提交。',
    input: { notice: '为升级附件存储，系统将在 2026 年 12 月 5 日 22:00 到 22:30 暂停上传。期间可继续查看和下载已有文件。升级结束后无需重新登录。' },
    schema: {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        tags: { type: 'array', minItems: 1, maxItems: 3, items: { type: 'string' } }
      },
      required: ['summary', 'tags'],
      additionalProperties: false
    }
  }
};
