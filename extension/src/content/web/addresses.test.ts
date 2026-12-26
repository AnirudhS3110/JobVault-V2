import { describe, expect, it } from 'vitest'
import { cleanAddress, isJobSystem, jobAddress, jobAddressMatch } from './addresses'

const BASE = 'https://www.example.test/careers'

describe('cleanAddress', () => {
  it('keeps http(s) addresses and drops tracking parameters and fragments', () => {
    const href =
      'https://www.example.test/jobs/123?utm_source=x&gh_jid=456&ref=abc&trk=feed&source=board&gclid=1&fbclid=2&page=2#apply'
    expect(cleanAddress(href, BASE)).toBe('https://www.example.test/jobs/123?gh_jid=456&page=2')
  })

  it('drops every listed tracking parameter but keeps ids', () => {
    const params = [
      'utm_campaign=a',
      'utm_medium=b',
      'gclid=c',
      'fbclid=d',
      'src=e',
      'sid=f',
      'xp=g',
      'px=h',
      'ref=i',
      'refId=j',
      'trk=k',
      'trackingId=l',
      'gh_src=m',
      'lever-source=n',
      'source=o',
      'from=p',
      'tk=q',
      'vjs=r',
    ]
    expect(cleanAddress(`https://acme.test/jobs/1?${params.join('&')}&jobId=99&jl=7`, BASE)).toBe(
      'https://acme.test/jobs/1?jobId=99&jl=7',
    )
  })

  it('keeps a hash that is a route and drops other hashes', () => {
    expect(cleanAddress('https://app.acme.test/#/jobs/123?utm_source=x', BASE)).toBe(
      'https://app.acme.test/#/jobs/123?utm_source=x',
    )
    expect(cleanAddress('https://app.acme.test/#!/jobs/123', BASE)).toBe(
      'https://app.acme.test/#!/jobs/123',
    )
    expect(cleanAddress('https://acme.test/jobs/123#apply', BASE)).toBe('https://acme.test/jobs/123')
  })

  it('resolves relative links and drops credentials and other schemes', () => {
    expect(cleanAddress('/jobs/123?utm_source=x', BASE)).toBe('https://www.example.test/jobs/123')
    expect(cleanAddress('https://user:pass@acme.test/jobs/123', BASE)).toBeNull()
    expect(cleanAddress('mailto:jobs@acme.test', BASE)).toBeNull()
    expect(cleanAddress('javascript:void(0)', BASE)).toBeNull()
    expect(cleanAddress('ftp://acme.test/jobs/123', BASE)).toBeNull()
  })
})

describe('jobAddress site rules', () => {
  it('reads Naukri job listings and drops their query', () => {
    expect(
      jobAddress(
        'https://www.naukri.com/job-listings-software-engineer-acme-pune-123456789?src=jobsearch&sid=1',
        BASE,
      ),
    ).toBe('https://www.naukri.com/job-listings-software-engineer-acme-pune-123456789')
    expect(jobAddress('https://www.naukri.com/it-software-jobs-in-pune?k=engineer', BASE)).toBeNull()
  })

  it('turns Indeed links with jk into viewjob addresses', () => {
    expect(
      jobAddress('https://www.indeed.com/jobs?q=engineer&l=Pune&jk=abc123def&from=serp&vjs=3', BASE),
    ).toBe('https://www.indeed.com/viewjob?jk=abc123def')
    expect(jobAddress('https://in.indeed.com/rc/clk?jk=abcdef123456&bb=xyz', BASE)).toBe(
      'https://in.indeed.com/viewjob?jk=abcdef123456',
    )
    expect(jobAddress('https://www.indeed.com/q-engineer-jobs-in-pune.html', BASE)).toBeNull()
  })

  it('reads Internshala job and internship detail links', () => {
    expect(
      jobAddress('https://internshala.com/job/detail/software-engineer-acme123?utm_source=x', BASE),
    ).toBe('https://internshala.com/job/detail/software-engineer-acme123')
    expect(jobAddress('https://internshala.com/internship/detail/web-development-123', BASE)).toBe(
      'https://internshala.com/internship/detail/web-development-123',
    )
    expect(jobAddress('https://internshala.com/jobs', BASE)).toBeNull()
  })

  it('reads foundit and monster job links', () => {
    expect(
      jobAddress('https://www.foundit.in/job/software-engineer-acme-123456?utm_source=x', BASE),
    ).toBe('https://www.foundit.in/job/software-engineer-acme-123456')
    expect(jobAddress('https://www.monster.com/job/software-engineer-12345?from=x', BASE)).toBe(
      'https://www.monster.com/job/software-engineer-12345',
    )
  })

  it('keeps only jl on Glassdoor job listings', () => {
    expect(
      jobAddress(
        'https://www.glassdoor.co.in/job-listing/software-engineer-acme-pune-JV_IC123?jl=987654&utm_source=x&filter=x',
        BASE,
      ),
    ).toBe(
      'https://www.glassdoor.co.in/job-listing/software-engineer-acme-pune-JV_IC123?jl=987654',
    )
    expect(jobAddress('https://www.glassdoor.co.in/Job/pune-software-engineer-jobs-SRCH.htm', BASE)).toBeNull()
  })

  it('reads Wellfound, Instahyre, Hirist, IIMJobs, Cutshort and Unstop jobs', () => {
    expect(jobAddress('https://wellfound.com/jobs/123456-software-engineer?utm_source=x', BASE)).toBe(
      'https://wellfound.com/jobs/123456-software-engineer',
    )
    expect(jobAddress('https://www.instahyre.com/job-12345-software-engineer-at-acme/', BASE)).toBe(
      'https://www.instahyre.com/job-12345-software-engineer-at-acme/',
    )
    expect(jobAddress('https://www.hirist.tech/j/software-engineer-acme-123456?ref=feed', BASE)).toBe(
      'https://www.hirist.tech/j/software-engineer-acme-123456',
    )
    expect(jobAddress('https://www.iimjobs.com/j/software-engineer-acme-123456', BASE)).toBe(
      'https://www.iimjobs.com/j/software-engineer-acme-123456',
    )
    expect(jobAddress('https://cutshort.io/job/software-engineer-acme-ABC123?utm_source=x', BASE)).toBe(
      'https://cutshort.io/job/software-engineer-acme-ABC123',
    )
    expect(jobAddress('https://unstop.com/jobs/software-engineer-acme-12345?utm_source=x', BASE)).toBe(
      'https://unstop.com/jobs/software-engineer-acme-12345',
    )
    expect(jobAddress('https://unstop.com/internships/data-analyst-acme-67890', BASE)).toBe(
      'https://unstop.com/internships/data-analyst-acme-67890',
    )
    expect(jobAddress('https://unstop.com/jobs', BASE)).toBeNull()
  })

  it('reads Greenhouse boards, embeds and apply links', () => {
    expect(
      jobAddress('https://boards.greenhouse.io/acme/jobs/1234567?gh_jid=1234567&utm_source=x', BASE),
    ).toBe('https://boards.greenhouse.io/acme/jobs/1234567?gh_jid=1234567')
    expect(jobAddress('https://job-boards.greenhouse.io/acme/jobs/7654321', BASE)).toBe(
      'https://job-boards.greenhouse.io/acme/jobs/7654321',
    )
    expect(jobAddress('https://job-boards.greenhouse.io/acme/jobs/7654321/apply', BASE)).toBe(
      'https://job-boards.greenhouse.io/acme/jobs/7654321',
    )
    expect(
      jobAddress('https://boards.greenhouse.io/embed/job_app?for=acme&token=12345&utm_source=x', BASE),
    ).toBe('https://boards.greenhouse.io/embed/job_app?for=acme&token=12345')
  })

  it('reads Lever, Ashby and Workable jobs and strips /apply or /application', () => {
    const uuid = '0f8fad5b-d9cb-469f-a165-70867728950e'
    expect(
      jobAddress(`https://jobs.lever.co/acme/${uuid}/apply?lever-source=LinkedIn`, BASE),
    ).toBe(`https://jobs.lever.co/acme/${uuid}`)
    expect(jobAddress(`https://jobs.ashbyhq.com/acme/${uuid}/application?utm_source=x`, BASE)).toBe(
      `https://jobs.ashbyhq.com/acme/${uuid}`,
    )
    expect(jobAddress('https://apply.workable.com/acme/j/ABC123DEF/apply/', BASE)).toBe(
      'https://apply.workable.com/acme/j/ABC123DEF',
    )
    expect(jobAddress('https://jobs.lever.co/acme/not-a-job', BASE)).toBeNull()
  })

  it('reads Workday, SmartRecruiters, Recruitee, Teamtailor, BambooHR, Zoho, Breezy, Keka and Darwinbox', () => {
    expect(
      jobAddress(
        'https://acme.wd3.myworkdayjobs.com/en-US/acme/job/Pune/Software-Engineer_R-123?utm_source=x',
        BASE,
      ),
    ).toBe('https://acme.wd3.myworkdayjobs.com/en-US/acme/job/Pune/Software-Engineer_R-123')
    expect(jobAddress('https://jobs.smartrecruiters.com/Acme/744000012345678?utm_source=x', BASE)).toBe(
      'https://jobs.smartrecruiters.com/Acme/744000012345678',
    )
    expect(jobAddress('https://acme.recruitee.com/o/software-engineer/apply', BASE)).toBe(
      'https://acme.recruitee.com/o/software-engineer',
    )
    expect(jobAddress('https://acme.teamtailor.com/jobs/123456-software-engineer?utm_source=x', BASE)).toBe(
      'https://acme.teamtailor.com/jobs/123456-software-engineer',
    )
    expect(jobAddress('https://acme.bamboohr.com/careers/123?utm_source=x', BASE)).toBe(
      'https://acme.bamboohr.com/careers/123',
    )
    expect(jobAddress('https://acme.zohorecruit.in/jobs/Careers/123456789?utm_source=x', BASE)).toBe(
      'https://acme.zohorecruit.in/jobs/Careers/123456789',
    )
    expect(jobAddress('https://acme.breezy.hr/p/abc123def-software-engineer/apply', BASE)).toBe(
      'https://acme.breezy.hr/p/abc123def-software-engineer',
    )
    expect(jobAddress('https://acme.keka.com/careers/jobdetails/abc-123?utm_source=x', BASE)).toBe(
      'https://acme.keka.com/careers/jobdetails/abc-123',
    )
    expect(jobAddress('https://acme.darwinbox.com/ms/candidate/careers/job/12345', BASE)).toBe(
      'https://acme.darwinbox.com/ms/candidate/careers/job/12345',
    )
  })
})

describe('jobAddress general rule', () => {
  it('accepts a job word followed by a number, a UUID or a slug', () => {
    expect(jobAddress('https://acme.test/careers/software-engineer-12345?utm_source=x', BASE)).toBe(
      'https://acme.test/careers/software-engineer-12345',
    )
    expect(
      jobAddress('https://acme.test/jobs/0f8fad5b-d9cb-469f-a165-70867728950e', BASE),
    ).toBe('https://acme.test/jobs/0f8fad5b-d9cb-469f-a165-70867728950e')
    expect(jobAddress('https://acme.test/job-openings/senior-engineer-remote', BASE)).toBe(
      'https://acme.test/job-openings/senior-engineer-remote',
    )
    expect(jobAddressMatch('https://acme.test/careers/our-culture-and-values', BASE)).toMatchObject({
      address: 'https://acme.test/careers/our-culture-and-values',
      slugOnly: true,
    })
    expect(jobAddressMatch('https://acme.test/careers/software-engineer-12345', BASE)?.slugOnly).toBe(false)
  })

  it('accepts job id query parameters and strips a trailing /apply or /application', () => {
    expect(jobAddress('https://acme.test/jobs?gh_jid=123', BASE)).toBe('https://acme.test/jobs?gh_jid=123')
    expect(jobAddress('https://acme.test/apply?jobId=42&utm_source=x', BASE)).toBe(
      'https://acme.test/apply?jobId=42',
    )
    expect(jobAddress('https://acme.test/careers/roles?requisitionId=R-9', BASE)).toBe(
      'https://acme.test/careers/roles?requisitionId=R-9',
    )
    expect(jobAddress('https://acme.test/jobs/123/apply?utm_source=x', BASE)).toBe(
      'https://acme.test/jobs/123',
    )
    expect(jobAddress('https://acme.test/careers/application', BASE)).toBeNull()
  })

  it('rejects search, category, location, team, company, department, page, login, saved, alerts, blog, article, salary, interview and tag pages', () => {
    const rejected = [
      'https://acme.test/jobs/search/software-engineer-123',
      'https://acme.test/jobs/category/engineering-123',
      'https://acme.test/careers/location/pune-123',
      'https://acme.test/jobs/team/design-123',
      'https://acme.test/jobs/company/acme-123',
      'https://acme.test/jobs/department/engineering-123',
      'https://acme.test/careers/page/2',
      'https://acme.test/jobs/login',
      'https://acme.test/jobs/saved',
      'https://acme.test/jobs/alerts',
      'https://acme.test/blog/software-engineer-123',
      'https://acme.test/article/software-engineer-123',
      'https://acme.test/jobs/salary/software-engineer-123',
      'https://acme.test/jobs/interview/software-engineer-123',
      'https://acme.test/tag/software-engineer-2026-01',
      'https://acme.test/careers/tags/engineer-123',
    ]
    for (const href of rejected) expect(jobAddress(href, BASE), href).toBeNull()
  })

  it('rejects city and skill listing addresses and pages without a later item', () => {
    const rejected = [
      'https://acme.test/jobs-in-pune',
      'https://acme.test/jobs-in-pune/12345',
      'https://acme.test/software-engineer-jobs',
      'https://acme.test/software-engineer-jobs/12345',
      'https://acme.test/software-engineer-jobs-in-pune',
      'https://acme.test/software-engineer-jobs-in-pune/12345',
      'https://acme.test/careers/our-culture',
      'https://acme.test/careers',
      'https://acme.test/',
      'https://acme.test/about/team-123',
    ]
    for (const href of rejected) expect(jobAddress(href, BASE), href).toBeNull()
  })
})

describe('isJobSystem', () => {
  it('recognises known job systems and their subdomains', () => {
    const known = [
      'boards.greenhouse.io',
      'jobs.lever.co',
      'jobs.ashbyhq.com',
      'apply.workable.com',
      'jobs.smartrecruiters.com',
      'acme.wd1.myworkdayjobs.com',
      'acme.recruitee.com',
      'acme.teamtailor.com',
      'acme.bamboohr.com',
      'acme.zohorecruit.in',
      'acme.breezy.hr',
      'acme.keka.com',
      'acme.darwinbox.com',
      'acme.freshteam.com',
      'jobs.jobvite.com',
      'acme.icims.com',
    ]
    for (const host of known) expect(isJobSystem(host), host).toBe(true)
    for (const host of ['linkedin.com', 'www.naukri.com', 'example.test', 'notgreenhouse.com']) {
      expect(isJobSystem(host), host).toBe(false)
    }
  })

  it('accepts a job below the page of its company or team', () => {
    for (const href of ['https://board.test/companies/acme/jobs/12345-engineer', 'https://board.test/teams/design/jobs/678']) {
      expect(jobAddress(href, BASE), href).toBe(href)
    }
    expect(jobAddress('https://board.test/companies/acme/jobs', BASE)).toBeNull()
  })

  it('marks a two-word slug as weak, and does not call it a job by its address alone', () => {
    const href = 'https://acme.test/careers/product-designer'
    expect(jobAddressMatch(href, BASE)).toEqual({ address: href, slugOnly: true, weak: true })
    expect(jobAddress(href, BASE)).toBeNull()
  })

  it('does not take a category of a known job site for a job', () => {
    expect(jobAddressMatch('https://internshala.com/internships/computer-science-internship/', BASE)).toBeNull()
    expect(jobAddressMatch('https://internshala.com/internships/marketing-internship/', BASE)).toBeNull()
  })
})
