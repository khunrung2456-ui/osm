
import React, { useState, useEffect, useMemo } from 'react';
import { Volunteer, Activity, ParticipationRecord, VolunteerSummary, ParticipationStatus } from '../types';
import { analyzeVolunteerPerformance } from '../services/geminiService';
import { GoogleGenAI } from "@google/genai";

interface EvaluationReportProps {
  volunteers: Volunteer[];
  activities: Activity[];
  records: ParticipationRecord[];
}

const EvaluationReport: React.FC<EvaluationReportProps> = ({ volunteers, activities, records }) => {
  const [summaries, setSummaries] = useState<VolunteerSummary[]>([]);
  const [selectedVoter, setSelectedVoter] = useState<VolunteerSummary | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  
  const [searchTerm, setSearchTerm] = useState('');
  const [rateFilter, setRateFilter] = useState<'All' | 'High' | 'Medium' | 'Low'>('All');
  const [showMonthlyModal, setShowMonthlyModal] = useState(false);
  
  // Find the most recent month with activities for better UX
  const [selectedYearMonth, setSelectedYearMonth] = useState(() => {
    if (activities && activities.length > 0) {
      const sortedActivities = [...activities].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      const latest = new Date(sortedActivities[0].date);
      return `${latest.getFullYear()}-${String(latest.getMonth() + 1).padStart(2, '0')}`;
    }
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });

  const [isGeneratingMonthlyAI, setIsGeneratingMonthlyAI] = useState(false);
  const [monthlyAISummary, setMonthlyAISummary] = useState('');

  useEffect(() => {
    const data = volunteers.map(v => {
      const vRecords = records.filter(r => r.volunteerId === v.id);
      const attended = vRecords.filter(r => r.status === ParticipationStatus.ATTENDED || r.status === ParticipationStatus.LATE).length;
      return {
        volunteer: v,
        totalActivities: activities.length,
        attendedCount: attended,
        attendanceRate: activities.length > 0 ? Math.round((attended / activities.length) * 100) : 0,
        participationHistory: vRecords
      };
    });
    setSummaries(data);
  }, [volunteers, activities, records]);

  const filteredSummaries = useMemo(() => {
    return summaries.filter(s => {
      const matchesName = s.volunteer.name.toLowerCase().includes(searchTerm.toLowerCase());
      let matchesRate = true;
      if (rateFilter === 'High') matchesRate = s.attendanceRate >= 80;
      else if (rateFilter === 'Medium') matchesRate = s.attendanceRate >= 50 && s.attendanceRate < 80;
      else if (rateFilter === 'Low') matchesRate = s.attendanceRate < 50;
      return matchesName && matchesRate;
    });
  }, [summaries, searchTerm, rateFilter]);

  const handleAIAnalysis = async (summary: VolunteerSummary) => {
    setIsAnalyzing(true);
    try {
      const analysis = await analyzeVolunteerPerformance(summary);
      setSelectedVoter({ ...summary, aiAnalysis: analysis });
    } catch (error) {
      setSelectedVoter({ ...summary, aiAnalysis: "ระบบ AI ไม่สามารถประมวลผลได้ในขณะนี้ กรุณาตรวจสอบการเชื่อมต่อ" });
    } finally {
      setIsAnalyzing(false);
    }
  };

  const monthlyData = useMemo(() => {
    const parts = selectedYearMonth.split('-');
    const year = parseInt(parts[0]);
    const month = parseInt(parts[1]);
    
    const filteredActivities = activities.filter(a => {
      const d = new Date(a.date);
      return d.getFullYear() === year && (d.getMonth() + 1) === month;
    });

    const activityIds = filteredActivities.map(a => a.id);
    const monthlySummaries = volunteers.map(v => {
      const vRecords = records.filter(r => r.volunteerId === v.id && activityIds.includes(r.activityId));
      const attended = vRecords.filter(r => r.status === ParticipationStatus.ATTENDED || r.status === ParticipationStatus.LATE).length;
      return {
        volunteer: v,
        total: filteredActivities.length,
        attended: attended,
        rate: filteredActivities.length > 0 ? Math.round((attended / filteredActivities.length) * 100) : 0
      };
    });

    const avgRate = monthlySummaries.length > 0 
      ? Math.round(monthlySummaries.reduce((acc, curr) => acc + curr.rate, 0) / monthlySummaries.length) 
      : 0;

    return {
      activities: filteredActivities,
      summaries: monthlySummaries,
      avgRate: avgRate,
      monthName: new Date(year, month - 1).toLocaleDateString('th-TH', { month: 'long', year: 'numeric' })
    };
  }, [selectedYearMonth, activities, records, volunteers]);

  const handleGenerateMonthlyAI = async () => {
    if (monthlyData.activities.length === 0) {
      setMonthlyAISummary("ไม่พบกิจกรรมในเดือนที่เลือก กรุณาเลือกเดือนที่มีการบันทึกกิจกรรมในระบบ");
      return;
    }

    setIsGeneratingMonthlyAI(true);
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      const prompt = `สรุปผลงานภาพรวม อสม. เดือน ${monthlyData.monthName}: กิจกรรม ${monthlyData.activities.length} ครั้ง, หัวข้อ: ${monthlyData.activities.map(a => a.title).join(', ')}, อัตราเช็คอินเฉลี่ย ${monthlyData.avgRate}%. ช่วยวิเคราะห์สั้นๆ และให้ข้อเสนอแนะ 3 ข้อ`;
      const response = await ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: { parts: [{ text: prompt }] }
      });
      setMonthlyAISummary(response.text || "AI ไม่สามารถสร้างบทสรุปได้");
    } catch (e) {
      setMonthlyAISummary("เกิดข้อผิดพลาดในการเรียกใช้ AI กรุณาลองใหม่อีกครั้ง");
    } finally {
      setIsGeneratingMonthlyAI(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 no-print">
        <h2 className="text-2xl font-bold text-slate-800">รายงานประเมินผล</h2>
        <div className="flex flex-wrap gap-2">
          <button 
            onClick={() => setShowMonthlyModal(true)}
            className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-xl font-bold shadow-lg transition-all flex items-center gap-2"
          >
            <span>📅</span> ออกรายงานสรุปรายเดือน
          </button>
        </div>
      </div>

      {/* Main Filter UI */}
      <div className="flex flex-col md:flex-row gap-4 no-print">
        <div className="relative flex-1">
          <input 
            type="text" 
            placeholder="ค้นหาชื่อ อสม. ..."
            className="w-full pl-10 pr-4 py-3 bg-white border border-slate-200 rounded-xl shadow-sm focus:ring-2 focus:ring-blue-500 outline-none"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
          <span className="absolute left-3 top-3.5">🔍</span>
        </div>
        <select 
          className="bg-white border border-slate-200 rounded-xl px-4 py-3 font-bold text-slate-700 outline-none focus:ring-2 focus:ring-blue-500"
          value={rateFilter}
          onChange={(e) => setRateFilter(e.target.value as any)}
        >
          <option value="All">ทุกระดับการเข้ากิจกรรม</option>
          <option value="High">ดีเยี่ยม (>= 80%)</option>
          <option value="Medium">ปกติ (50-79%)</option>
          <option value="Low">ควรปรับปรุง (&lt; 50%)</option>
        </select>
      </div>

      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden no-print">
        <table className="w-full text-left">
          <thead className="bg-slate-50 border-b">
            <tr>
              <th className="p-4 text-sm font-bold text-slate-600">ชื่อ-นามสกุล</th>
              <th className="p-4 text-sm font-bold text-slate-600">หมู่บ้าน</th>
              <th className="p-4 text-sm font-bold text-slate-600">เช็คอิน/กิจกรรม</th>
              <th className="p-4 text-sm font-bold text-slate-600">ร้อยละ</th>
              <th className="p-4 text-sm font-bold text-slate-600"></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {filteredSummaries.map((s, idx) => (
              <tr key={idx} className="hover:bg-slate-50 transition-colors">
                <td className="p-4 font-bold text-slate-800">{s.volunteer.name}</td>
                <td className="p-4 text-sm text-slate-500">{s.volunteer.village}</td>
                <td className="p-4 text-sm text-slate-800">{s.attendedCount} / {s.totalActivities}</td>
                <td className="p-4">
                  <span className={`font-bold ${s.attendanceRate >= 80 ? 'text-emerald-600' : s.attendanceRate >= 50 ? 'text-blue-600' : 'text-rose-600'}`}>
                    {s.attendanceRate}%
                  </span>
                </td>
                <td className="p-4 text-right">
                  <button 
                    onClick={() => { setSelectedVoter(s); if (!s.aiAnalysis) handleAIAnalysis(s); }}
                    className="text-blue-600 font-bold text-sm hover:underline"
                  >วิเคราะห์ AI</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Monthly Modal */}
      {showMonthlyModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-md flex items-center justify-center p-4 z-[200] no-print">
          <div className="bg-white p-6 md:p-10 rounded-[2.5rem] w-full max-w-5xl h-[92vh] overflow-hidden shadow-2xl relative flex flex-col">
            <button onClick={() => setShowMonthlyModal(false)} className="absolute top-6 right-6 text-2xl p-2">✕</button>
            
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 gap-4">
              <div>
                <h3 className="text-2xl font-black text-slate-900">สรุปรายงานประจำเดือน</h3>
                <p className="text-slate-500 text-sm">ข้อมูลจะถูกดึงตามเดือนที่ท่านเลือกจากรายการกิจกรรม</p>
              </div>
              <input 
                type="month" 
                value={selectedYearMonth}
                onChange={(e) => { setSelectedYearMonth(e.target.value); setMonthlyAISummary(''); }}
                className="border-2 border-blue-100 p-3 rounded-2xl font-bold text-blue-600"
              />
            </div>

            <div className="flex-1 overflow-y-auto bg-slate-50 p-4 md:p-8 rounded-3xl border border-slate-200 shadow-inner">
              <div className="bg-white p-6 md:p-12 shadow-lg border border-slate-100 mx-auto max-w-[850px] print-container">
                <div className="text-center mb-10 border-b-8 border-blue-600 pb-8">
                  <h1 className="text-3xl font-black text-blue-900 mb-2">รายงานผลการปฏิบัติงาน อสม.</h1>
                  <p className="text-xl font-bold text-slate-600">ประจำเดือน {monthlyData.monthName}</p>
                </div>

                {monthlyData.activities.length > 0 ? (
                  <div className="space-y-10">
                    <div className="grid grid-cols-3 gap-6">
                      <div className="text-center bg-slate-50 p-6 rounded-3xl border border-slate-100">
                        <p className="text-xs font-black text-slate-400 mb-1 uppercase tracking-wider">กิจกรรมจัดขึ้น</p>
                        <p className="text-4xl font-black text-slate-800">{monthlyData.activities.length}</p>
                      </div>
                      <div className="text-center bg-blue-50 p-6 rounded-3xl border border-blue-100">
                        <p className="text-xs font-black text-blue-400 mb-1 uppercase tracking-wider">จำนวน อสม.</p>
                        <p className="text-4xl font-black text-blue-800">{volunteers.length}</p>
                      </div>
                      <div className="text-center bg-emerald-50 p-6 rounded-3xl border border-emerald-100">
                        <p className="text-xs font-black text-emerald-400 mb-1 uppercase tracking-wider">เช็คอินเฉลี่ย</p>
                        <p className="text-4xl font-black text-emerald-800">{monthlyData.avgRate}%</p>
                      </div>
                    </div>

                    <div>
                      <h4 className="font-black text-slate-800 mb-4 text-xl flex items-center gap-2">
                        <span className="text-blue-600">✨</span> สรุปวิเคราะห์โดย AI
                      </h4>
                      <div className="bg-gradient-to-br from-blue-50/50 to-white p-8 rounded-3xl border-2 border-blue-100/50 min-h-[150px]">
                        {isGeneratingMonthlyAI ? (
                          <div className="flex flex-col items-center justify-center py-6">
                            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-blue-600 mb-3"></div>
                            <p className="text-blue-600 font-black">กำลังประมวลผลข้อมูลทางสถิติด้วย AI...</p>
                          </div>
                        ) : monthlyAISummary ? (
                          <p className="text-base leading-relaxed text-slate-700 whitespace-pre-wrap">{monthlyAISummary}</p>
                        ) : (
                          <div className="text-center no-print py-4">
                            <p className="text-slate-400 mb-4 font-bold">กดปุ่มเพื่อใช้ AI วิเคราะห์ความสำเร็จและให้ข้อเสนอแนะประจำเดือน</p>
                            <button 
                              onClick={handleGenerateMonthlyAI}
                              className="bg-blue-600 text-white px-8 py-3 rounded-full font-black shadow-xl hover:scale-105 transition-all"
                            >ประมวลผลสรุปภาพรวมด้วย AI ✨</button>
                          </div>
                        )}
                      </div>
                    </div>

                    <div>
                      <h4 className="font-black text-slate-800 mb-4 text-xl">รายละเอียดความร่วมมือรายบุคคล</h4>
                      <table className="w-full border-collapse">
                        <thead className="bg-slate-100">
                          <tr>
                            <th className="border-2 p-3 text-left">ชื่อ-นามสกุล</th>
                            <th className="border-2 p-3 text-center">มา/รวม</th>
                            <th className="border-2 p-3 text-center">ร้อยละ</th>
                            <th className="border-2 p-3 text-center">ผลการประเมิน</th>
                          </tr>
                        </thead>
                        <tbody>
                          {monthlyData.summaries.map((s, idx) => (
                            <tr key={idx}>
                              <td className="border-2 p-3 font-bold">{s.volunteer.name}</td>
                              <td className="border-2 p-3 text-center">{s.attended}/{s.total}</td>
                              <td className="border-2 p-3 text-center font-bold text-blue-600">{s.rate}%</td>
                              <td className="border-2 p-3 text-center">
                                <span className={`font-black ${s.rate >= 80 ? 'text-emerald-600' : s.rate >= 50 ? 'text-amber-600' : 'text-rose-600'}`}>
                                  {s.rate >= 80 ? 'ดีเยี่ยม' : s.rate >= 50 ? 'ผ่านเกณฑ์' : 'ต้องพัฒนา'}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <div className="py-24 text-center">
                    <div className="text-7xl mb-6 opacity-30">📅</div>
                    <h3 className="text-2xl font-black text-slate-800 mb-2">ไม่พบข้อมูลกิจกรรมในเดือน {monthlyData.monthName}</h3>
                    <p className="text-slate-500 max-w-md mx-auto">โปรดตรวจสอบว่าท่านได้บันทึกกิจกรรมในเมนู "กิจกรรม" ของเดือนนี้แล้วหรือยัง หรือเปลี่ยนไปเลือกเดือนอื่นเพื่อดูรายงาน</p>
                  </div>
                )}

                <div className="mt-24 flex justify-end pr-8">
                  <div className="text-center border-t-2 border-slate-300 pt-3 w-64">
                    <p className="text-sm font-bold text-slate-500">ลงชื่อ ผู้ประเมินผล</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex gap-4 mt-8 no-print">
              <button onClick={() => setShowMonthlyModal(false)} className="flex-1 py-4 text-slate-500 font-black hover:bg-slate-50 rounded-2xl transition-colors">ย้อนกลับ</button>
              <button 
                onClick={() => window.print()}
                disabled={monthlyData.activities.length === 0}
                className={`flex-[3] py-4 rounded-2xl font-black shadow-2xl flex items-center justify-center gap-3 transition-all ${monthlyData.activities.length > 0 ? 'bg-blue-600 text-white hover:bg-blue-700 active:scale-95' : 'bg-slate-200 text-slate-400 cursor-not-allowed'}`}
              >
                <span>🖨️</span> สั่งพิมพ์รายงานเป็น PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Individual detail modal stays the same but with better formatting */}
      {selectedVoter && (
         <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 z-[210] no-print">
            <div className="bg-white p-8 rounded-[2rem] w-full max-w-2xl shadow-2xl relative">
                <button onClick={() => setSelectedVoter(null)} className="absolute top-6 right-6 text-xl">✕</button>
                <div className="flex items-center gap-4 mb-8">
                    <div className="w-16 h-16 bg-blue-100 rounded-2xl flex items-center justify-center text-3xl">🧑‍⚕️</div>
                    <div>
                        <h3 className="text-2xl font-black text-slate-800">{selectedVoter.volunteer.name}</h3>
                        <p className="text-slate-500 font-bold">{selectedVoter.volunteer.village}</p>
                    </div>
                </div>
                <div className="bg-blue-50/50 p-6 rounded-3xl border border-blue-100 mb-6">
                    <h4 className="font-black text-blue-800 mb-3 flex items-center gap-2">✨ บทวิเคราะห์ AI รายบุคคล</h4>
                    <div className="text-slate-700 leading-relaxed italic">
                        {isAnalyzing ? "กำลังประมวลผล..." : selectedVoter.aiAnalysis}
                    </div>
                </div>
                <button onClick={() => setSelectedVoter(null)} className="w-full py-4 bg-slate-900 text-white rounded-2xl font-black shadow-lg">ปิดหน้าต่าง</button>
            </div>
         </div>
      )}
    </div>
  );
};

export default EvaluationReport;
