const express = require('express');
const cors = require('cors');
const multer = require('multer');
const fetch = require('node-fetch');
const FormData = require('form-data');

const app = express();
const PORT = process.env.PORT || 3000;

// Your OpenAI API Key
const OPENAI_API_KEY = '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';

// Middleware
app.use(cors());
app.use(express.json());

// Configure multer for file uploads
const upload = multer({
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB limit
  storage: multer.memoryStorage()
});

// Root endpoint
app.get('/', (req, res) => {
  res.json({ 
    message: 'Radio Analyzer API is running!',
    endpoints: ['/process'],
    timestamp: new Date().toISOString()
  });
});

// Combined endpoint for transcribe + analyze
app.post('/process', upload.single('audio'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No audio file provided' });
    }

    console.log(`Processing: ${req.file.originalname} (${req.file.size} bytes)`);

    // Step 1: Transcribe with Whisper
    const formData = new FormData();
    formData.append('file', req.file.buffer, {
      filename: req.file.originalname,
      contentType: req.file.mimetype
    });
    formData.append('model', 'whisper-1');
    formData.append('language', 'nl');

    const transcribeResponse = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${OPENAI_API_KEY}`,
        ...formData.getHeaders()
      },
      body: formData
    });

    if (!transcribeResponse.ok) {
      const error = await transcribeResponse.json();
      console.error('Transcription error:', error);
      return res.status(transcribeResponse.status).json({
        error: 'Transcription failed',
        details: error.error?.message || 'Unknown error'
      });
    }

    const transcription = await transcribeResponse.json();
    const transcript = transcription.text;

    console.log(`Transcription complete: ${transcript.length} characters`);

    // Step 2: Analyze with GPT
    const analysisPrompt = `Analyze this Dutch/Flemish radio show transcript and return ONLY valid JSON:

TRANSCRIPT: "${transcript}"

Return this exact JSON structure:
{
  "sentiment": {
    "positive": 45,
    "neutral": 35,
    "negative": 20
  },
  "topics": {
    "political": {
      "Prime Minister": 2,
      "Parliament": 1
    },
    "sports": {
      "Football": 3,
      "Champions League": 1
    },
    "news": {
      "Weather": 2,
      "Traffic": 1
    },
    "other": {
      "Music": 4,
      "Interviews": 2
    }
  },
  "speakers": 3,
  "summary": "Brief summary of main topics discussed"
}

Focus on Belgian/Flemish context. Only return the JSON, no other text.`;

    const gptResponse = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${OPENAI_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: 'You are an expert content analyst. Return only valid JSON, no explanations or additional text.'
          },
          {
            role: 'user',
            content: analysisPrompt
          }
        ],
        max_tokens: 1000,
        temperature: 0.1
      })
    });

    if (!gptResponse.ok) {
      const error = await gptResponse.json();
      console.error('Analysis error:', error);
      return res.status(gptResponse.status).json({
        error: 'Analysis failed',
        details: error.error?.message || 'Unknown error'
      });
    }

    const gptResult = await gptResponse.json();
    let analysis;

    try {
      const content = gptResult.choices[0].message.content;
      // Try to extract JSON from response
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        analysis = JSON.parse(jsonMatch[0]);
      } else {
        throw new Error('No JSON found in response');
      }
    } catch (parseError) {
      console.error('JSON parsing failed:', parseError);
      // Fallback analysis
      analysis = {
        sentiment: { positive: 50, neutral: 30, negative: 20 },
        topics: {
          political: {},
          sports: {},
          news: {},
          other: { "General Discussion": transcript.split(' ').length > 100 ? 5 : 1 }
        },
        speakers: 2,
        summary: "Analysis completed with basic categorization"
      };
    }

    // Calculate costs
    const transcriptionCost = Math.max(1, Math.ceil(req.file.size / (1024 * 1024))) * 0.006;
    const analysisCost = (transcript.length / 4) * 0.0001; // Rough estimate

    console.log(`Analysis complete. Cost: $${(transcriptionCost + analysisCost).toFixed(4)}`);

    // Return everything
    res.json({
      success: true,
      transcript: transcript,
      analysis: analysis,
      metadata: {
        filename: req.file.originalname,
        fileSize: req.file.size,
        wordCount: transcript.split(/\s+/).length,
        transcriptionCost: transcriptionCost.toFixed(3),
        analysisCost: analysisCost.toFixed(4),
        totalCost: (transcriptionCost + analysisCost).toFixed(4)
      }
    });

  } catch (error) {
    console.error('Server error:', error);
    res.status(500).json({
      error: 'Internal server error',
      details: error.message
    });
  }
});

// Error handling
app.use((error, req, res, next) => {
  console.error('Express error:', error);
  res.status(500).json({
    error: 'Server error',
    details: error.message
  });
});

app.listen(PORT, () => {
  console.log(`🚀 Radio Analyzer API running on port ${PORT}`);
  console.log(`📡 Ready to process audio files!`);
});

module.exports = app;